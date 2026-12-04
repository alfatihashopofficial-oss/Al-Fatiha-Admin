import crypto from 'node:crypto';
import { FieldValue, type Firestore, type Timestamp } from 'firebase-admin/firestore';
import type {
  DepositPaymentAccountType,
  ResellerWalletRecord,
  WalletDepositRequestRecord,
  WalletTransactionRecord,
  WithdrawalPaymentMethod,
} from '../types/commerce.ts';

export function bdtToPoishaExact(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function poishaToBdtExact(poisha: number): number {
  const n = Number(poisha);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function normalizeDepositTrxId(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, 64);
}

export function hashNormalizedTrxId(normalizedTrx: string): string {
  return sha256Hex(normalizedTrx);
}

export function buildWalletTrxLockId(trxHash: string): string {
  return `WTRX-${trxHash.slice(0, 48)}`;
}

export function buildWalletDepositIdemId(scope: string, actorUid: string, rawKey: string): string {
  return `WDIDEM-${sha256Hex(`${scope}:${actorUid}:${rawKey}`).slice(0, 48)}`;
}

export function buildZiniPaySettlementLockId(invoiceId: string): string {
  return `ZSET-${sha256Hex(invoiceId).slice(0, 48)}`;
}

export function maskTrxPreview(normalizedTrx: string): string {
  if (!normalizedTrx) return '***';
  if (normalizedTrx.length <= 6) return `${normalizedTrx.slice(0, 2)}***`;
  return `${normalizedTrx.slice(0, 3)}***${normalizedTrx.slice(-3)}`;
}

export function classifyDepositFirestoreError(err: unknown): {
  isQuota: boolean;
  isUnavailable: boolean;
  statusCode: number;
  errorCode: string;
  messageBn: string;
} {
  const msg = err instanceof Error ? err.message : String(err || '');
  const upper = msg.toUpperCase();
  if (
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('HTTP_429') ||
    upper.includes('429')
  ) {
    return {
      isQuota: true,
      isUnavailable: true,
      statusCode: 429,
      errorCode: 'FIRESTORE_QUOTA_EXCEEDED',
      messageBn:
        'ডাটাবেস কোটা সাময়িকভাবে পূর্ণ হয়েছে (HTTP 429)। নিরাপত্তা নিশ্চিত করতে অনুরোধটি সম্পন্ন করা হয়নি; কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }
  if (upper.includes('PERMISSION_DENIED') || upper.includes('HTTP_403')) {
    return {
      isQuota: false,
      isUnavailable: false,
      statusCode: 403,
      errorCode: 'FIRESTORE_PERMISSION_DENIED',
      messageBn: 'ডাটাবেস অনুমতি প্রত্যাখ্যাত হয়েছে (Permission Denied)।',
    };
  }
  if (
    upper.includes('ABORTED') ||
    upper.includes('FAILED_PRECONDITION') ||
    upper.includes('ALREADY_EXISTS')
  ) {
    return {
      isQuota: false,
      isUnavailable: true,
      statusCode: 409,
      errorCode: 'FIRESTORE_CONCURRENCY_CONFLICT',
      messageBn: 'একই সময়ে একাধিক অনুরোধ আসার কারণে লেনদেনটি আটকে দেওয়া হয়েছে। অনুগ্রহ করে রিফ্রেশ করে আবার চেষ্টা করুন।',
    };
  }
  return {
    isQuota: false,
    isUnavailable: true,
    statusCode: 503,
    errorCode: 'FIRESTORE_UNAVAILABLE',
    messageBn:
      'ডাটাবেস সংযোগ সাময়িকভাবে ব্যর্থ হয়েছে (HTTP 503)। নিরাপত্তা নিশ্চিত করতে কোনো ব্যালেন্স পরিবর্তন করা হয়নি; অনুগ্রহ করে আবার চেষ্টা করুন।',
  };
}

function toIsoSafe(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && typeof (value as Timestamp).toDate === 'function') {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (value instanceof Date) return value.toISOString();
  return '';
}

export function buildInitialWalletFields(resellerUid: string): Record<string, any> {
  return {
    resellerUid,
    ownerUid: resellerUid,
    hasWalletDocument: true,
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
  };
}

function buildAdminAuditLogDoc(params: {
  logId: string;
  actionType: string;
  adminUid: string;
  adminEmail: string;
  targetCollection: string;
  targetId: string;
  summaryBn: string;
  details: Record<string, unknown>;
  createdAtValue: unknown;
}): Record<string, any> {
  const detailsJson = JSON.stringify(params.details).slice(0, 1990);
  const summaryBn =
    String(params.summaryBn || '').trim().length >= 3
      ? String(params.summaryBn).trim().slice(0, 490)
      : 'Admin wallet action executed';
  return {
    logId: params.logId,
    actionType: String(params.actionType).slice(0, 80),
    adminUid: String(params.adminUid).slice(0, 128),
    adminEmail: String(params.adminEmail || 'admin@alfatiha.shop').slice(0, 160),
    targetCollection: String(params.targetCollection).slice(0, 64),
    targetId: String(params.targetId).slice(0, 128),
    summaryBn,
    detailsJson,
    createdAt: params.createdAtValue,
  };
}

function computeDebtOffsetAndBalances(params: {
  prevAvailableBdt: number;
  prevOutstandingReturnBdt: number;
  prevTotalAdjustedBdt: number;
  prevTotalDepositsBdt: number;
  depositAmountPoisha: number;
}): {
  debtOffsetAppliedBdt: number;
  netBalanceAddedBdt: number;
  nextAvailableBalanceBdt: number;
  nextOutstandingReturnChargesBdt: number;
  nextTotalAdjustedBdt: number;
  nextTotalDepositsBdt: number;
} {
  const prevAvailPoisha = bdtToPoishaExact(params.prevAvailableBdt);
  const curOutstandingPoisha = Math.max(0, bdtToPoishaExact(params.prevOutstandingReturnBdt));
  const effectiveDebtPoisha = Math.max(
    curOutstandingPoisha,
    prevAvailPoisha < 0 ? Math.abs(prevAvailPoisha) : 0
  );

  const debtOffsetPoisha = Math.min(params.depositAmountPoisha, effectiveDebtPoisha);
  const netAddedPoisha = Math.max(0, params.depositAmountPoisha - debtOffsetPoisha);
  const nextOutstandingPoisha = Math.max(0, curOutstandingPoisha - debtOffsetPoisha);
  const negClearedPoisha =
    prevAvailPoisha < 0 ? Math.min(Math.abs(prevAvailPoisha), debtOffsetPoisha) : 0;

  const walletDeltaPoisha = negClearedPoisha + netAddedPoisha;
  const nextAvailPoisha = prevAvailPoisha + walletDeltaPoisha;
  const nextAdjPoisha = bdtToPoishaExact(params.prevTotalAdjustedBdt) + walletDeltaPoisha;
  const nextDepositsPoisha =
    Math.max(0, bdtToPoishaExact(params.prevTotalDepositsBdt)) + params.depositAmountPoisha;

  return {
    debtOffsetAppliedBdt: poishaToBdtExact(debtOffsetPoisha),
    netBalanceAddedBdt: poishaToBdtExact(netAddedPoisha),
    nextAvailableBalanceBdt: poishaToBdtExact(nextAvailPoisha),
    nextOutstandingReturnChargesBdt: poishaToBdtExact(nextOutstandingPoisha),
    nextTotalAdjustedBdt: poishaToBdtExact(nextAdjPoisha),
    nextTotalDepositsBdt: poishaToBdtExact(nextDepositsPoisha),
  };
}

export interface SubmitManualDepositParams {
  depositId: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  amountBdt: number;
  paymentMethod: WithdrawalPaymentMethod;
  receivingNumber: string;
  accountType: DepositPaymentAccountType;
  senderMobile: string;
  normalizedTrxId: string;
  trxHash: string;
  trxLockId: string;
  note: string;
  idempotencyKey?: string;
}

export interface SubmitManualDepositResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  messageBn?: string;
  deduplicated?: boolean;
  deposit?: WalletDepositRequestRecord;
}

export interface VerifyManualDepositParams {
  depositId: string;
  decision: 'verified' | 'rejected';
  adminUid: string;
  adminEmail: string;
  adminNote: string;
  idempotencyKey?: string;
}

export interface VerifyManualDepositResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  messageBn?: string;
  deduplicated?: boolean;
  deposit?: WalletDepositRequestRecord;
  wallet?: Partial<ResellerWalletRecord>;
  ledgerTransaction?: WalletTransactionRecord | null;
}

export interface AdjustResellerWalletParams {
  resellerUid: string;
  amountBdt: number;
  direction: 'credit' | 'debit';
  reason: string;
  adminUid: string;
  adminEmail: string;
  transactionId: string;
  idempotencyKey: string;
}

export interface AdjustResellerWalletResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  messageBn?: string;
  deduplicated?: boolean;
  wallet?: Partial<ResellerWalletRecord>;
  ledgerTransaction?: WalletTransactionRecord;
}

export interface SettleZiniPayWalletDepositParams {
  invoiceId: string;
  resellerUid: string;
  resellerName: string;
  resellerEmail: string;
  purpose: 'wallet_deposit' | 'outstanding_repayment';
  depositId: string;
  amountBdt: number;
  paymentMethod: string;
  verifiedTransactionId: string;
  settlementSignature: string;
}

export interface SettleZiniPayWalletDepositResult {
  ok: boolean;
  statusCode: number;
  alreadySettled?: boolean;
  errorCode?: string;
  messageBn?: string;
  deposit?: WalletDepositRequestRecord;
  wallet?: Partial<ResellerWalletRecord>;
  ledgerTransaction?: WalletTransactionRecord;
}

export interface WalletDepositBackend {
  readonly mode: 'admin_sdk' | 'rest_token' | 'simulator';
  readonly supportsZiniPayServerSettlement: boolean;
  getUserAccountStatus(
    uid: string
  ): Promise<{ exists: boolean; accountStatus: string; name?: string; email?: string }>;
  submitManualDeposit(params: SubmitManualDepositParams): Promise<SubmitManualDepositResult>;
  verifyManualDepositByAdmin(params: VerifyManualDepositParams): Promise<VerifyManualDepositResult>;
  adjustResellerWalletByAdmin(params: AdjustResellerWalletParams): Promise<AdjustResellerWalletResult>;
  settleVerifiedZiniPayWalletDeposit(
    params: SettleZiniPayWalletDepositParams
  ): Promise<SettleZiniPayWalletDepositResult>;
}

export class FirestoreAdminWalletDepositBackend implements WalletDepositBackend {
  public readonly mode = 'admin_sdk' as const;
  public readonly supportsZiniPayServerSettlement = true;
  private readonly db: Firestore;

  constructor(db: Firestore) {
    this.db = db;
  }

  public async getUserAccountStatus(
    uid: string
  ): Promise<{ exists: boolean; accountStatus: string; name?: string; email?: string }> {
    const snap = await this.db.collection('users').doc(uid).get();
    if (!snap.exists) {
      return { exists: false, accountStatus: 'active' };
    }
    const data = (snap.data() || {}) as Record<string, any>;
    return {
      exists: true,
      accountStatus: String(data.accountStatus || 'active').trim().toLowerCase(),
      name: String(data.name || data.displayName || '').trim(),
      email: String(data.email || '').trim().toLowerCase(),
    };
  }

  public async submitManualDeposit(
    params: SubmitManualDepositParams
  ): Promise<SubmitManualDepositResult> {
    const fingerprint = sha256Hex(
      `${params.resellerUid}|${params.paymentMethod}|${bdtToPoishaExact(params.amountBdt)}|${params.trxHash}|${params.senderMobile}`
    );
    const idemId = params.idempotencyKey
      ? buildWalletDepositIdemId('submit', params.resellerUid, params.idempotencyKey)
      : '';
    const depositRef = this.db.collection('walletDeposits').doc(params.depositId);
    const lockRef = this.db.collection('walletTrxLocks').doc(params.trxLockId);
    const idemRef = idemId ? this.db.collection('walletDepositIdempotency').doc(idemId) : null;

    // Pre-check legacy collections cleanly without mutating or deleting any legacy records
    const [legacyDepSnap, legacyOrdSnap] = await Promise.all([
      this.db
        .collection('walletDeposits')
        .where('transactionId', '==', params.normalizedTrxId)
        .limit(10)
        .get(),
      this.db
        .collection('orders')
        .where('deliveryChargeTransactionId', '==', params.normalizedTrxId)
        .limit(10)
        .get(),
    ]);

    for (const d of legacyDepSnap.docs) {
      const data = d.data() as Record<string, any>;
      if (String(data.status || '') !== 'rejected') {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'DUPLICATE_TRANSACTION_ID',
          messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে অন্য একটি ডিপোজিটে ব্যবহৃত হয়েছে। একই TrxID পুনরায় ব্যবহার করা যাবে না।`,
        };
      }
    }
    for (const o of legacyOrdSnap.docs) {
      const data = o.data() as Record<string, any>;
      if (String(data.paymentVerificationStatus || '') !== 'rejected') {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'DUPLICATE_TRANSACTION_ID',
          messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিপূর্বে একটি অর্ডার পেমেন্টে ব্যবহৃত হয়েছে। একই TrxID পুনরায় ব্যবহার করা যাবে না।`,
        };
      }
    }

    const nowIso = new Date().toISOString();

    return this.db.runTransaction(async (tx) => {
      if (idemRef) {
        const idemSnap = await tx.get(idemRef);
        if (idemSnap.exists) {
          const idata = (idemSnap.data() || {}) as Record<string, any>;
          if (idata.requestFingerprint && idata.requestFingerprint !== fingerprint) {
            return {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন ডিপোজিট তথ্য পাঠানো হয়েছে।',
            };
          }
          const existingDepSnap = await tx.get(
            this.db.collection('walletDeposits').doc(String(idata.targetId || ''))
          );
          if (existingDepSnap.exists) {
            return {
              ok: true,
              statusCode: 200,
              deduplicated: true,
              deposit: {
                ...(existingDepSnap.data() as WalletDepositRequestRecord),
                createdAt: toIsoSafe(existingDepSnap.data()?.createdAt) || nowIso,
                updatedAt: toIsoSafe(existingDepSnap.data()?.updatedAt) || nowIso,
              },
            };
          }
        }
      }

      const [existingDepositSnap, existingLockSnap] = await Promise.all([
        tx.get(depositRef),
        tx.get(lockRef),
      ]);

      if (existingDepositSnap.exists) {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'DUPLICATE_DEPOSIT_ID',
          messageBn: 'ডিপোজিট আইডি ইতিমধ্যে বিদ্যমান। অনুগ্রহ করে আবার চেষ্টা করুন।',
        };
      }

      if (existingLockSnap.exists) {
        const lockData = (existingLockSnap.data() || {}) as Record<string, any>;
        if (String(lockData.status || '') !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে ব্যবহৃত হয়েছে। একই TrxID দিয়ে একাধিক ডিপোজিট গ্রহণযোগ্য নয়।`,
          };
        }
      }

      const amountBdt = poishaToBdtExact(bdtToPoishaExact(params.amountBdt));
      const depositDoc: Record<string, any> = {
        depositId: params.depositId,
        resellerUid: params.resellerUid,
        resellerName: params.resellerName,
        resellerEmail: params.resellerEmail,
        amountBdt,
        currency: 'BDT',
        paymentMethod: params.paymentMethod,
        receivingNumber: params.receivingNumber,
        accountType: params.accountType,
        senderMobile: params.senderMobile,
        transactionId: params.normalizedTrxId,
        normalizedTransactionId: params.normalizedTrxId,
        trxHash: params.trxHash,
        trxLockId: params.trxLockId,
        note: params.note,
        status: 'pending_verification',
        debtOffsetAppliedBdt: 0,
        netBalanceAddedBdt: 0,
        balanceAfterBdt: 0,
        adminNote: '',
        processedBy: '',
        processedByEmail: '',
        ledgerTransactionId: '',
        verifiedOrRejectedAt: '',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const lockDoc: Record<string, any> = {
        lockId: params.trxLockId,
        trxHash: params.trxHash,
        trxPreview: maskTrxPreview(params.normalizedTrxId),
        resellerUid: params.resellerUid,
        depositId: params.depositId,
        sourceType: 'manual_deposit',
        status: 'pending_verification',
        amountBdt,
        paymentMethod: params.paymentMethod,
        createdAt: existingLockSnap.exists
          ? existingLockSnap.data()?.createdAt || FieldValue.serverTimestamp()
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(depositRef, depositDoc);
      tx.set(lockRef, lockDoc);
      if (idemRef) {
        tx.set(idemRef, {
          idemId,
          scope: 'submit',
          actorUid: params.resellerUid,
          targetId: params.depositId,
          requestFingerprint: fingerprint,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      return {
        ok: true,
        statusCode: 201,
        deposit: {
          ...(depositDoc as unknown as WalletDepositRequestRecord),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      };
    });
  }

  public async verifyManualDepositByAdmin(
    params: VerifyManualDepositParams
  ): Promise<VerifyManualDepositResult> {
    const cleanNote = String(params.adminNote || '').trim().slice(0, 240);
    if (params.decision === 'rejected' && cleanNote.length < 3) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_REJECTION_REASON',
        messageBn: 'ডিপোজিট প্রত্যাখ্যান (Reject) করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
      };
    }

    const depositRef = this.db.collection('walletDeposits').doc(params.depositId);
    const ledgerTxnId = `DEPOSIT-${params.depositId}`;
    const txnRef = this.db.collection('walletTransactions').doc(ledgerTxnId);
    const idemId = params.idempotencyKey
      ? buildWalletDepositIdemId('verify', params.adminUid, params.idempotencyKey)
      : '';
    const idemRef = idemId ? this.db.collection('walletDepositIdempotency').doc(idemId) : null;
    const auditLogId = `AUD-DEP-${sha256Hex(`${params.depositId}:${params.decision}:${Date.now()}:${Math.random()}`).slice(0, 24)}`;
    const auditRef = this.db.collection('adminAuditLogs').doc(auditLogId);
    const nowIso = new Date().toISOString();

    return this.db.runTransaction(async (tx) => {
      if (idemRef) {
        const idemSnap = await tx.get(idemRef);
        if (idemSnap.exists) {
          const idata = (idemSnap.data() || {}) as Record<string, any>;
          const fp = `${params.depositId}:${params.decision}`;
          if (idata.requestFingerprint && idata.requestFingerprint !== fp) {
            return {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন সিদ্ধান্ত পাঠানো হয়েছে।',
            };
          }
          const existingDep = await tx.get(depositRef);
          return {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            deposit: existingDep.exists
              ? ({
                  ...(existingDep.data() as WalletDepositRequestRecord),
                  createdAt: toIsoSafe(existingDep.data()?.createdAt) || nowIso,
                  updatedAt: toIsoSafe(existingDep.data()?.updatedAt) || nowIso,
                })
              : undefined,
            messageBn: 'এই ডিপোজিট যাচাইকরণ অনুরোধটি ইতিমধ্যে প্রসেস করা হয়েছে।',
          };
        }
      }

      const depSnap = await tx.get(depositRef);
      if (!depSnap.exists) {
        return {
          ok: false,
          statusCode: 404,
          errorCode: 'DEPOSIT_NOT_FOUND',
          messageBn: 'ডিপোজিট রিকোয়েস্ট খুঁজে পাওয়া যায়নি।',
        };
      }

      const depData = (depSnap.data() || {}) as Record<string, any>;
      const currentStatus = String(depData.status || '');
      if (currentStatus !== 'pending_verification') {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'DEPOSIT_ALREADY_PROCESSED',
          messageBn: `এই ডিপোজিট রিকোয়েস্টটি ইতিমধ্যে "${currentStatus}" হিসেবে নিষ্পত্তি হয়েছে। দ্বিতীয়বার ভেরিফাই করা যাবে না।`,
        };
      }

      const targetResellerUid = String(depData.resellerUid || '').trim();
      const depositPoisha = bdtToPoishaExact(Number(depData.amountBdt || 0));
      if (!targetResellerUid || depositPoisha < 100 || depositPoisha > bdtToPoishaExact(500000)) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INVALID_DEPOSIT_RECORD',
          messageBn: 'ডিপোজিট রেকর্ডে বৈধ ইউজার বা টাকার পরিমাণ পাওয়া যায়নি।',
        };
      }
      const depositAmountBdt = poishaToBdtExact(depositPoisha);

      const normalizedTrx = normalizeDepositTrxId(
        String(depData.normalizedTransactionId || depData.transactionId || '')
      );
      if (normalizedTrx.length < 4) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INVALID_TRX_ID',
          messageBn: 'ডিপোজিটে বৈধ Transaction ID নেই।',
        };
      }
      const trxHash = String(depData.trxHash || hashNormalizedTrxId(normalizedTrx));
      const trxLockId = String(depData.trxLockId || buildWalletTrxLockId(trxHash));
      const lockRef = this.db.collection('walletTrxLocks').doc(trxLockId);

      const [existingLockSnap, existingTxnSnap] = await Promise.all([
        tx.get(lockRef),
        tx.get(txnRef),
      ]);

      if (params.decision === 'rejected') {
        const finalNote = cleanNote || 'ট্রানজেকশন আইডি ভেরিফিকেশনে মেলেনি।';
        const depUpdate = {
          status: 'rejected',
          adminNote: finalNote,
          processedBy: params.adminUid,
          processedByEmail: params.adminEmail,
          verifiedOrRejectedAt: nowIso,
          updatedAt: FieldValue.serverTimestamp(),
        };
        tx.update(depositRef, depUpdate);

        if (
          existingLockSnap.exists &&
          String(existingLockSnap.data()?.depositId || '') === params.depositId
        ) {
          tx.update(lockRef, {
            status: 'rejected',
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (!existingLockSnap.exists) {
          tx.set(lockRef, {
            lockId: trxLockId,
            trxHash,
            trxPreview: maskTrxPreview(normalizedTrx),
            resellerUid: targetResellerUid,
            depositId: params.depositId,
            sourceType: 'manual_deposit',
            status: 'rejected',
            amountBdt: depositAmountBdt,
            paymentMethod: String(depData.paymentMethod || 'bkash'),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(
          auditRef,
          buildAdminAuditLogDoc({
            logId: auditLogId,
            actionType: 'wallet_deposit_rejected',
            adminUid: params.adminUid,
            adminEmail: params.adminEmail,
            targetCollection: 'walletDeposits',
            targetId: params.depositId,
            summaryBn: `ডিপোজিট #${params.depositId} প্রত্যাখ্যাত (৳${depositAmountBdt}): ${finalNote}`,
            details: {
              depositId: params.depositId,
              resellerUid: targetResellerUid,
              amountBdt: depositAmountBdt,
              decision: 'rejected',
              adminNote: finalNote,
            },
            createdAtValue: FieldValue.serverTimestamp(),
          })
        );

        if (idemRef) {
          tx.set(idemRef, {
            idemId,
            scope: 'verify',
            actorUid: params.adminUid,
            targetId: params.depositId,
            requestFingerprint: `${params.depositId}:rejected`,
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        return {
          ok: true,
          statusCode: 200,
          deposit: {
            ...(depData as unknown as WalletDepositRequestRecord),
            status: 'rejected',
            adminNote: finalNote,
            processedBy: params.adminUid,
            processedByEmail: params.adminEmail,
            verifiedOrRejectedAt: nowIso,
            createdAt: toIsoSafe(depData.createdAt) || nowIso,
            updatedAt: nowIso,
          },
          ledgerTransaction: null,
          messageBn: `ডিপোজিট #${params.depositId} প্রত্যাখ্যান করা হয়েছে। ওয়ালেটে কোনো ব্যালেন্স যোগ হয়নি।`,
        };
      }

      // VERIFIED path
      if (existingTxnSnap.exists) {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'DUPLICATE_LEDGER_ENTRY',
          messageBn: 'এই ডিপোজিটের লেজার এন্ট্রি ইতিমধ্যে তৈরি হয়েছে (দ্বিতীয়বার ক্রেডিট প্রতিরোধ করা হয়েছে)।',
        };
      }

      if (existingLockSnap.exists) {
        const lockData = (existingLockSnap.data() || {}) as Record<string, any>;
        if (
          String(lockData.depositId || '') !== params.depositId &&
          String(lockData.status || '') !== 'rejected'
        ) {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `সতর্কতা: এই Transaction ID (${normalizedTrx}) ইতিমধ্যে অন্য ডিপোজিটে (${String(lockData.depositId || '')}) ব্যবহৃত বা যাচাইকৃত হয়েছে!`,
          };
        }
      }

      // Legacy collision audit on walletDeposits & orders inside transaction context (never mutates/deletes legacy docs)
      const [legacyDepositsSnap, legacyOrdersSnap] = await Promise.all([
        tx.get(
          this.db
            .collection('walletDeposits')
            .where('transactionId', '==', normalizedTrx)
            .limit(10)
        ),
        tx.get(
          this.db
            .collection('orders')
            .where('deliveryChargeTransactionId', '==', normalizedTrx)
            .limit(10)
        ),
      ]);

      for (const d of legacyDepositsSnap.docs) {
        if (d.id === params.depositId) continue;
        const other = d.data() as Record<string, any>;
        if (String(other.status || '') !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'LEGACY_DUPLICATE_TRANSACTION_ID',
            messageBn: `লিগ্যাসি TrxID সতর্কতা: এই Transaction ID (${normalizedTrx}) পূর্বে ডিপোজিট #${d.id}-এ ব্যবহৃত হয়েছে!`,
          };
        }
      }
      for (const o of legacyOrdersSnap.docs) {
        const ord = o.data() as Record<string, any>;
        if (String(ord.paymentVerificationStatus || '') !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'LEGACY_ORDER_DUPLICATE_TRANSACTION_ID',
            messageBn: `লিগ্যাসি TrxID সতর্কতা: এই Transaction ID (${normalizedTrx}) পূর্বে অর্ডার #${o.id}-এ ব্যবহৃত হয়েছে!`,
          };
        }
      }

      const walletRef = this.db.collection('resellerWallets').doc(targetResellerUid);
      const walletSnap = await tx.get(walletRef);
      const baseWallet = walletSnap.exists
        ? ({ ...buildInitialWalletFields(targetResellerUid), ...(walletSnap.data() || {}) } as Record<string, any>)
        : buildInitialWalletFields(targetResellerUid);

      const calc = computeDebtOffsetAndBalances({
        prevAvailableBdt: Number(baseWallet.availableBalanceBdt || 0),
        prevOutstandingReturnBdt: Number(baseWallet.outstandingReturnChargesBdt || 0),
        prevTotalAdjustedBdt: Number(baseWallet.totalAdjustedBdt || 0),
        prevTotalDepositsBdt: Number(baseWallet.totalDepositsBdt || 0),
        depositAmountPoisha: depositPoisha,
      });

      const nextWalletFields: Record<string, any> = {
        ...baseWallet,
        resellerUid: targetResellerUid,
        ownerUid: targetResellerUid,
        hasWalletDocument: true,
        availableBalanceBdt: calc.nextAvailableBalanceBdt,
        outstandingReturnChargesBdt: calc.nextOutstandingReturnChargesBdt,
        totalAdjustedBdt: calc.nextTotalAdjustedBdt,
        totalDepositsBdt: calc.nextTotalDepositsBdt,
        currency: 'BDT',
        updatedAt: FieldValue.serverTimestamp(),
      };

      const descParts: string[] = [
        `ওয়ালেট ডিপোজিট / ব্যালেন্স অ্যাড ৳${depositAmountBdt} (${String(depData.paymentMethod || 'bkash').toUpperCase()} TrxID: ${normalizedTrx})`,
      ];
      if (calc.debtOffsetAppliedBdt > 0) {
        descParts.push(`বকেয়া রিটার্ন দায় সমন্বয় -৳${calc.debtOffsetAppliedBdt}`);
      }
      descParts.push(
        `ব্যবহারযোগ্য ব্যালেন্স: ${
          calc.nextAvailableBalanceBdt < 0
            ? `-৳${Math.abs(calc.nextAvailableBalanceBdt)}`
            : `৳${calc.nextAvailableBalanceBdt}`
        }`
      );

      const ledgerDoc: Record<string, any> = {
        transactionId: ledgerTxnId,
        resellerUid: targetResellerUid,
        orderId: '',
        withdrawalRequestId: '',
        type: 'wallet_deposit',
        direction: 'credit',
        amount: depositAmountBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        currency: 'BDT',
        status: 'completed',
        description: descParts.join(' | ').slice(0, 400),
        processedBy: params.adminUid,
        idempotencyKey: `idem_dep_${params.depositId}`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const finalAdminNote = cleanNote || 'ডিপোজিট ভেরিফাইড ও ওয়ালেটে যুক্ত হয়েছে।';
      const depUpdate: Record<string, any> = {
        status: 'verified',
        debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
        netBalanceAddedBdt: calc.netBalanceAddedBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        adminNote: finalAdminNote,
        processedBy: params.adminUid,
        processedByEmail: params.adminEmail,
        ledgerTransactionId: ledgerTxnId,
        trxLockId,
        trxHash,
        normalizedTransactionId: normalizedTrx,
        verifiedOrRejectedAt: nowIso,
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(walletRef, nextWalletFields);
      tx.set(txnRef, ledgerDoc);
      tx.update(depositRef, depUpdate);
      tx.set(lockRef, {
        lockId: trxLockId,
        trxHash,
        trxPreview: maskTrxPreview(normalizedTrx),
        resellerUid: targetResellerUid,
        depositId: params.depositId,
        sourceType: 'manual_deposit',
        status: 'verified',
        amountBdt: depositAmountBdt,
        paymentMethod: String(depData.paymentMethod || 'bkash'),
        createdAt: existingLockSnap.exists
          ? existingLockSnap.data()?.createdAt || FieldValue.serverTimestamp()
          : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(
        auditRef,
        buildAdminAuditLogDoc({
          logId: auditLogId,
          actionType: 'wallet_deposit_verified',
          adminUid: params.adminUid,
          adminEmail: params.adminEmail,
          targetCollection: 'walletDeposits',
          targetId: params.depositId,
          summaryBn: `ডিপোজিট #${params.depositId} ভেরিফাইড (৳${depositAmountBdt}, বকেয়া সমন্বয়: ৳${calc.debtOffsetAppliedBdt}, যোগকৃত: ৳${calc.netBalanceAddedBdt})`,
          details: {
            depositId: params.depositId,
            resellerUid: targetResellerUid,
            amountBdt: depositAmountBdt,
            decision: 'verified',
            debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
            netBalanceAddedBdt: calc.netBalanceAddedBdt,
            balanceAfterBdt: calc.nextAvailableBalanceBdt,
          },
          createdAtValue: FieldValue.serverTimestamp(),
        })
      );

      if (idemRef) {
        tx.set(idemRef, {
          idemId,
          scope: 'verify',
          actorUid: params.adminUid,
          targetId: params.depositId,
          requestFingerprint: `${params.depositId}:verified`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      return {
        ok: true,
        statusCode: 200,
        deposit: {
          ...(depData as unknown as WalletDepositRequestRecord),
          ...depUpdate,
          createdAt: toIsoSafe(depData.createdAt) || nowIso,
          updatedAt: nowIso,
        },
        wallet: {
          ...(nextWalletFields as unknown as ResellerWalletRecord),
          updatedAt: nowIso,
        },
        ledgerTransaction: {
          ...(ledgerDoc as unknown as WalletTransactionRecord),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        messageBn: `ডিপোজিট #${params.depositId} সফলভাবে ভেরিফাই ও ওয়ালেটে যুক্ত হয়েছে।`,
      };
    });
  }

  public async adjustResellerWalletByAdmin(
    params: AdjustResellerWalletParams
  ): Promise<AdjustResellerWalletResult> {
    const cleanReason = String(params.reason || '').trim().slice(0, 300);
    if (cleanReason.length < 3) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_REASON',
        messageBn: 'ওয়ালেট সমন্বয়ের সুনির্দিষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।',
      };
    }

    const amountPoisha = bdtToPoishaExact(params.amountBdt);
    if (amountPoisha < 100 || amountPoisha > bdtToPoishaExact(5000000)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_AMOUNT',
        messageBn: 'সঠিক টাকার পরিমাণ দিন (৳১ থেকে ৳৫০,০০,০০০)।',
      };
    }
    const amountBdt = poishaToBdtExact(amountPoisha);
    const idemId = buildWalletDepositIdemId('adjust', params.resellerUid, params.idempotencyKey);
    const fingerprint = sha256Hex(
      `${params.resellerUid}|${params.direction}|${amountPoisha}|${cleanReason}`
    );

    const idemRef = this.db.collection('walletDepositIdempotency').doc(idemId);
    const walletRef = this.db.collection('resellerWallets').doc(params.resellerUid);
    const ledgerRef = this.db.collection('walletTransactions').doc(params.transactionId);
    const auditLogId = `AUD-ADJ-${sha256Hex(`${params.transactionId}:${Date.now()}:${Math.random()}`).slice(0, 24)}`;
    const auditRef = this.db.collection('adminAuditLogs').doc(auditLogId);
    const nowIso = new Date().toISOString();

    return this.db.runTransaction(async (tx) => {
      const [idemSnap, existingLedgerSnap, walletSnap] = await Promise.all([
        tx.get(idemRef),
        tx.get(ledgerRef),
        tx.get(walletRef),
      ]);

      if (idemSnap.exists) {
        const idata = (idemSnap.data() || {}) as Record<string, any>;
        if (idata.requestFingerprint && idata.requestFingerprint !== fingerprint) {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            messageBn: 'একই Idempotency Key দিয়ে ভিন্ন ওয়ালেট সমন্বয় পাঠানো হয়েছে।',
          };
        }
        return {
          ok: true,
          statusCode: 200,
          deduplicated: true,
          wallet: walletSnap.exists
            ? ({ ...(walletSnap.data() as ResellerWalletRecord), updatedAt: nowIso })
            : undefined,
          messageBn: 'এই ওয়ালেট সমন্বয় অনুরোধটি ইতিমধ্যে সম্পন্ন হয়েছে (ডুপ্লিকেট প্রতিরোধ)।',
        };
      }

      if (existingLedgerSnap.exists) {
        return {
          ok: true,
          statusCode: 200,
          deduplicated: true,
          wallet: walletSnap.exists
            ? ({ ...(walletSnap.data() as ResellerWalletRecord), updatedAt: nowIso })
            : undefined,
          messageBn: 'এই ওয়ালেট সমন্বয় অনুরোধটি ইতিমধ্যে সম্পন্ন হয়েছে।',
        };
      }

      const baseWallet = walletSnap.exists
        ? ({ ...buildInitialWalletFields(params.resellerUid), ...(walletSnap.data() || {}) } as Record<string, any>)
        : buildInitialWalletFields(params.resellerUid);

      const prevAvailPoisha = bdtToPoishaExact(Number(baseWallet.availableBalanceBdt || 0));
      const prevAdjPoisha = bdtToPoishaExact(Number(baseWallet.totalAdjustedBdt || 0));

      let nextAvailPoisha = prevAvailPoisha;
      let nextAdjPoisha = prevAdjPoisha;

      if (params.direction === 'credit') {
        nextAvailPoisha += amountPoisha;
        nextAdjPoisha += amountPoisha;
      } else {
        if (prevAvailPoisha < amountPoisha) {
          return {
            ok: false,
            statusCode: 400,
            errorCode: 'INSUFFICIENT_WALLET_BALANCE',
            messageBn: `রিসেলারের পর্যাপ্ত ব্যালেন্স নেই (বর্তমান ব্যালেন্স: ৳${poishaToBdtExact(prevAvailPoisha)}, কর্তন করতে চাওয়া হয়েছে: ৳${amountBdt})।`,
          };
        }
        nextAvailPoisha -= amountPoisha;
        nextAdjPoisha -= amountPoisha;
      }

      const nextAvailableBalanceBdt = poishaToBdtExact(nextAvailPoisha);
      const nextWalletFields: Record<string, any> = {
        ...baseWallet,
        resellerUid: params.resellerUid,
        ownerUid: params.resellerUid,
        hasWalletDocument: true,
        availableBalanceBdt: nextAvailableBalanceBdt,
        totalAdjustedBdt: poishaToBdtExact(nextAdjPoisha),
        currency: 'BDT',
        updatedAt: FieldValue.serverTimestamp(),
      };

      const ledgerDoc: Record<string, any> = {
        transactionId: params.transactionId,
        resellerUid: params.resellerUid,
        orderId: '',
        withdrawalRequestId: '',
        type: 'admin_manual_adjustment',
        direction: params.direction,
        amount: amountBdt,
        balanceAfterBdt: nextAvailableBalanceBdt,
        currency: 'BDT',
        status: 'completed',
        description: `অ্যাডমিন সমন্বয় (${params.direction === 'credit' ? 'যোগ' : 'কর্তন'}): ${cleanReason}`.slice(0, 400),
        processedBy: params.adminUid,
        idempotencyKey: `idem_${params.transactionId}`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(walletRef, nextWalletFields);
      tx.set(ledgerRef, ledgerDoc);
      tx.set(
        auditRef,
        buildAdminAuditLogDoc({
          logId: auditLogId,
          actionType: 'wallet_adjusted',
          adminUid: params.adminUid,
          adminEmail: params.adminEmail,
          targetCollection: 'resellerWallets',
          targetId: params.resellerUid,
          summaryBn: `রিসেলার ওয়ালেট সমন্বয় (${params.direction === 'credit' ? '+' : '-'}৳${amountBdt}): ${cleanReason}`,
          details: {
            resellerUid: params.resellerUid,
            amountBdt,
            direction: params.direction,
            reason: cleanReason,
            transactionId: params.transactionId,
          },
          createdAtValue: FieldValue.serverTimestamp(),
        })
      );
      tx.set(idemRef, {
        idemId,
        scope: 'adjust',
        actorUid: params.resellerUid,
        targetId: params.transactionId,
        requestFingerprint: fingerprint,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        ok: true,
        statusCode: 200,
        wallet: {
          ...(nextWalletFields as unknown as ResellerWalletRecord),
          updatedAt: nowIso,
        },
        ledgerTransaction: {
          ...(ledgerDoc as unknown as WalletTransactionRecord),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        messageBn: `ওয়ালেট সফলভাবে সমন্বয় করা হয়েছে (${params.direction === 'credit' ? '+' : '-'}৳${amountBdt})।`,
      };
    });
  }

  public async settleVerifiedZiniPayWalletDeposit(
    params: SettleZiniPayWalletDepositParams
  ): Promise<SettleZiniPayWalletDepositResult> {
    const normalizedTrx = normalizeDepositTrxId(params.verifiedTransactionId);
    if (normalizedTrx.length < 4) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_GATEWAY_TRX_ID',
        messageBn: 'ZiniPay থেকে বৈধ Transaction ID পাওয়া যায়নি।',
      };
    }

    const depositPoisha = bdtToPoishaExact(params.amountBdt);
    if (depositPoisha < 100 || depositPoisha > bdtToPoishaExact(500000)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_DEPOSIT_AMOUNT',
        messageBn: 'ZiniPay ডিপোজিটের পরিমাণ অনুমোদিত সীমার বাইরে।',
      };
    }
    const amountBdt = poishaToBdtExact(depositPoisha);

    const ziniLockId = buildZiniPaySettlementLockId(params.invoiceId);
    const trxHash = hashNormalizedTrxId(normalizedTrx);
    const trxLockId = buildWalletTrxLockId(trxHash);
    const ledgerTxId = `TXN-ZINI-${sha256Hex(params.invoiceId).slice(0, 20).toUpperCase()}`;

    const ziniLockRef = this.db.collection('zinipaySettlementLocks').doc(ziniLockId);
    const trxLockRef = this.db.collection('walletTrxLocks').doc(trxLockId);
    const ledgerRef = this.db.collection('walletTransactions').doc(ledgerTxId);
    const depositRef = this.db.collection('walletDeposits').doc(params.depositId);
    const walletRef = this.db.collection('resellerWallets').doc(params.resellerUid);
    const nowIso = new Date().toISOString();

    return this.db.runTransaction(async (tx) => {
      const [ziniLockSnap, trxLockSnap, ledgerSnap, depositSnap, walletSnap] = await Promise.all([
        tx.get(ziniLockRef),
        tx.get(trxLockRef),
        tx.get(ledgerRef),
        tx.get(depositRef),
        tx.get(walletRef),
      ]);

      if (ziniLockSnap.exists || ledgerSnap.exists) {
        return {
          ok: true,
          statusCode: 200,
          alreadySettled: true,
          deposit: depositSnap.exists
            ? ({
                ...(depositSnap.data() as WalletDepositRequestRecord),
                createdAt: toIsoSafe(depositSnap.data()?.createdAt) || nowIso,
                updatedAt: toIsoSafe(depositSnap.data()?.updatedAt) || nowIso,
              })
            : undefined,
          wallet: walletSnap.exists
            ? ({ ...(walletSnap.data() as ResellerWalletRecord), updatedAt: nowIso })
            : undefined,
          messageBn: `ZiniPay ইনভয়েস (#${params.invoiceId}) ইতিমধ্যে সেটেল ও ওয়ালেটে যুক্ত হয়েছে।`,
        };
      }

      if (trxLockSnap.exists) {
        const lockData = (trxLockSnap.data() || {}) as Record<string, any>;
        if (
          String(lockData.depositId || '') !== params.depositId &&
          String(lockData.status || '') !== 'rejected'
        ) {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `সতর্কতা: ZiniPay Transaction ID (${normalizedTrx}) ইতিমধ্যে অন্য ডিপোজিটে ব্যবহৃত হয়েছে!`,
          };
        }
      }

      const [legacyDepositsSnap, legacyOrdersSnap] = await Promise.all([
        tx.get(
          this.db
            .collection('walletDeposits')
            .where('transactionId', '==', normalizedTrx)
            .limit(10)
        ),
        tx.get(
          this.db
            .collection('orders')
            .where('deliveryChargeTransactionId', '==', normalizedTrx)
            .limit(10)
        ),
      ]);
      for (const d of legacyDepositsSnap.docs) {
        if (d.id === params.depositId) continue;
        if (String(d.data()?.status || '') !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'LEGACY_DUPLICATE_TRANSACTION_ID',
            messageBn: `ZiniPay Transaction ID (${normalizedTrx}) ইতিপূর্বে অন্য ডিপোজিটে ব্যবহৃত হয়েছে!`,
          };
        }
      }
      for (const o of legacyOrdersSnap.docs) {
        if (String(o.data()?.paymentVerificationStatus || '') !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'LEGACY_ORDER_DUPLICATE_TRANSACTION_ID',
            messageBn: `ZiniPay Transaction ID (${normalizedTrx}) ইতিপূর্বে অন্য অর্ডারে ব্যবহৃত হয়েছে!`,
          };
        }
      }

      const baseWallet = walletSnap.exists
        ? ({ ...buildInitialWalletFields(params.resellerUid), ...(walletSnap.data() || {}) } as Record<string, any>)
        : buildInitialWalletFields(params.resellerUid);

      const calc = computeDebtOffsetAndBalances({
        prevAvailableBdt: Number(baseWallet.availableBalanceBdt || 0),
        prevOutstandingReturnBdt: Number(baseWallet.outstandingReturnChargesBdt || 0),
        prevTotalAdjustedBdt: Number(baseWallet.totalAdjustedBdt || 0),
        prevTotalDepositsBdt: Number(baseWallet.totalDepositsBdt || 0),
        depositAmountPoisha: depositPoisha,
      });

      const nextWalletFields: Record<string, any> = {
        ...baseWallet,
        resellerUid: params.resellerUid,
        ownerUid: params.resellerUid,
        hasWalletDocument: true,
        availableBalanceBdt: calc.nextAvailableBalanceBdt,
        outstandingReturnChargesBdt: calc.nextOutstandingReturnChargesBdt,
        totalAdjustedBdt: calc.nextTotalAdjustedBdt,
        totalDepositsBdt: calc.nextTotalDepositsBdt,
        zinipayLastSettledInvoiceId: params.invoiceId,
        zinipayLastDepositId: params.depositId,
        currency: 'BDT',
        updatedAt: FieldValue.serverTimestamp(),
      };

      const methodUpper = String(params.paymentMethod || 'bkash').toUpperCase();
      const depositDoc: Record<string, any> = {
        depositId: params.depositId,
        resellerUid: params.resellerUid,
        resellerName: params.resellerName,
        resellerEmail: params.resellerEmail,
        amountBdt,
        currency: 'BDT',
        paymentMethod: 'zinipay',
        receivingNumber: 'ZiniPay Gateway',
        accountType: 'merchant',
        senderMobile: methodUpper,
        transactionId: normalizedTrx,
        normalizedTransactionId: normalizedTrx,
        trxHash,
        trxLockId,
        note:
          params.purpose === 'outstanding_repayment'
            ? `ZiniPay বকেয়া পরিশোধ (${methodUpper})`
            : `ZiniPay ইনস্ট্যান্ট ওয়ালেট ডিপোজিট (${methodUpper})`,
        status: 'verified',
        debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
        netBalanceAddedBdt: calc.netBalanceAddedBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        adminNote: `Server-verified via ZiniPay API (Invoice: ${params.invoiceId})`,
        processedBy: 'zinipay_server_verifier',
        processedByEmail: 'system@zinipay.com',
        ledgerTransactionId: ledgerTxId,
        verifiedOrRejectedAt: nowIso,
        zinipayInvoiceId: params.invoiceId,
        zinipayPurpose: params.purpose,
        zinipaySettlementSignature: params.settlementSignature,
        zinipayTransactionId: normalizedTrx,
        zinipayPaymentMethod: String(params.paymentMethod || 'bkash').toLowerCase(),
        zinipayVerifiedAt: nowIso,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const ledgerDoc: Record<string, any> = {
        transactionId: ledgerTxId,
        resellerUid: params.resellerUid,
        orderId: '',
        withdrawalRequestId: params.depositId,
        type: 'wallet_deposit',
        direction: 'credit',
        amount: amountBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        currency: 'BDT',
        status: 'completed',
        description:
          params.purpose === 'outstanding_repayment'
            ? `ZiniPay বকেয়া পরিশোধ (৳${amountBdt} • ${methodUpper} • TrxID: ${normalizedTrx})`
            : `ZiniPay ওয়ালেট ডিপোজিট (৳${amountBdt} • ${methodUpper} • TrxID: ${normalizedTrx})`,
        processedBy: 'zinipay_gateway',
        idempotencyKey: `zinipay_${params.invoiceId}`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      tx.set(walletRef, nextWalletFields);
      tx.set(depositRef, depositDoc);
      tx.set(ledgerRef, ledgerDoc);
      tx.set(trxLockRef, {
        lockId: trxLockId,
        trxHash,
        trxPreview: maskTrxPreview(normalizedTrx),
        resellerUid: params.resellerUid,
        depositId: params.depositId,
        sourceType: 'zinipay_deposit',
        status: 'verified',
        amountBdt,
        paymentMethod: 'zinipay',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(ziniLockRef, {
        lockId: ziniLockId,
        invoiceId: params.invoiceId,
        resellerUid: params.resellerUid,
        depositId: params.depositId,
        ledgerTransactionId: ledgerTxId,
        amountBdt,
        trxHash,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        ok: true,
        statusCode: 200,
        alreadySettled: false,
        deposit: {
          ...(depositDoc as unknown as WalletDepositRequestRecord),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        wallet: {
          ...(nextWalletFields as unknown as ResellerWalletRecord),
          updatedAt: nowIso,
        },
        ledgerTransaction: {
          ...(ledgerDoc as unknown as WalletTransactionRecord),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        messageBn:
          params.purpose === 'outstanding_repayment'
            ? `ZiniPay-এর মাধ্যমে ৳${amountBdt} বকেয়া পরিশোধ সফলভাবে সম্পন্ন হয়েছে!`
            : `ZiniPay-এর মাধ্যমে ৳${amountBdt} আপনার ওয়ালেটে সফলভাবে যুক্ত হয়েছে!`,
      };
    });
  }
}

export function createFirestoreAdminWalletDepositBackend(
  db: Firestore
): FirestoreAdminWalletDepositBackend {
  return new FirestoreAdminWalletDepositBackend(db);
}

// ============================================================================
// REST TOKEN BACKEND (For Preview/No-SA environments using caller Firebase ID Token)
// ============================================================================

export function encodeRestFieldValue(val: unknown): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeRestFieldValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeRestFieldValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function decodeRestField(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return arr.map((item: any) => decodeRestField(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields || {})) {
      out[k] = decodeRestField(v);
    }
    return out;
  }
  return undefined;
}

export function decodeRestDocument(doc: {
  name?: string;
  fields?: Record<string, any>;
  updateTime?: string;
}): Record<string, any> {
  const parsed: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc?.fields || {})) {
    parsed[k] = decodeRestField(v);
  }
  if (doc?.name) {
    const parts = doc.name.split('/');
    parsed.__docId = parts[parts.length - 1];
  }
  return parsed;
}

export function extractRestErrorMessage(
  errText: string,
  status: number
): { errorCode: string; message: string } {
  try {
    const parsed = JSON.parse(errText) as { error?: { status?: string; message?: string } };
    const code = String(parsed?.error?.status || `HTTP_${status}`);
    const message = String(parsed?.error?.message || `Firestore REST HTTP ${status}`);
    return { errorCode: code, message };
  } catch {
    return {
      errorCode: `HTTP_${status}`,
      message: errText.slice(0, 200) || `Firestore REST HTTP ${status}`,
    };
  }
}

export interface RestCommitWriteSpec {
  collectionName: string;
  docId: string;
  fields: Record<string, any>;
  updateMaskFields?: string[];
  serverTimestampFields?: string[];
  currentDocument?: { exists?: boolean; updateTime?: string };
}

export interface RestBatchDocSnap {
  exists: boolean;
  data?: Record<string, any>;
  updateTime?: string;
}

export class RestTokenWalletDepositBackend implements WalletDepositBackend {
  public readonly mode = 'rest_token' as const;
  public readonly supportsZiniPayServerSettlement = false;
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly apiKey: string;
  private readonly idToken: string;

  constructor(options: {
    projectId: string;
    databaseId: string;
    apiKey?: string;
    idToken?: string;
  }) {
    this.projectId = options.projectId;
    this.databaseId = options.databaseId || '(default)';
    this.apiKey = String(options.apiKey || '').trim();
    this.idToken = String(options.idToken || '').trim();
  }

  private getRestBaseUrl(): string {
    const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
    return emulatorHost ? `http://${emulatorHost}/v1` : 'https://firestore.googleapis.com/v1';
  }

  private getDbRoot(): string {
    return `projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.databaseId)}`;
  }

  private getRawDbRoot(): string {
    return `projects/${this.projectId}/databases/${this.databaseId}`;
  }

  private buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(extra || {}),
    };
    if (this.idToken) {
      headers.Authorization = `Bearer ${this.idToken}`;
    }
    return headers;
  }

  private appendKeyIfPublic(url: string): string {
    if (this.idToken || !this.apiKey) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}key=${encodeURIComponent(this.apiKey)}`;
  }

  private async getDocument(
    collectionName: string,
    docId: string
  ): Promise<RestBatchDocSnap> {
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents/${encodeURIComponent(
        collectionName
      )}/${encodeURIComponent(docId)}`
    );
    const res = await fetch(url, {
      method: 'GET',
      headers: this.buildAuthHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return { exists: false };
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const parsed = JSON.parse(rawText) as {
      name?: string;
      fields?: Record<string, any>;
      updateTime?: string;
    };
    return {
      exists: true,
      data: decodeRestDocument(parsed),
      updateTime: parsed.updateTime,
    };
  }

  private async beginTransaction(): Promise<string> {
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:beginTransaction`
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ options: { readWrite: {} } }),
      signal: AbortSignal.timeout(8000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const parsed = JSON.parse(rawText) as { transaction?: string };
    const txId = String(parsed?.transaction || '').trim();
    if (!txId) {
      throw new Error('UNAVAILABLE: Firestore beginTransaction returned empty transaction token.');
    }
    return txId;
  }

  private async rollbackTransaction(transaction: string): Promise<void> {
    if (!transaction) return;
    try {
      const url = this.appendKeyIfPublic(
        `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:rollback`
      );
      await fetch(url, {
        method: 'POST',
        headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ transaction }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Best-effort rollback cleanup must not mask primary error
    }
  }

  private async batchGetDocuments(
    targets: Array<{ collectionName: string; docId: string }>,
    transaction?: string
  ): Promise<Map<string, RestBatchDocSnap>> {
    const result = new Map<string, RestBatchDocSnap>();
    if (targets.length === 0) return result;

    const dbRoot = this.getRawDbRoot();
    const docPaths = targets.map((t) => `${dbRoot}/documents/${t.collectionName}/${t.docId}`);
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:batchGet`
    );
    const payload: Record<string, any> = { documents: docPaths };
    if (transaction) {
      payload.transaction = transaction;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }

    const rows = JSON.parse(rawText) as Array<{
      found?: { name?: string; fields?: Record<string, any>; updateTime?: string };
      missing?: string;
    }>;

    const resolveKeyFromFullName = (fullName: string): string => {
      const marker = '/documents/';
      const idx = fullName.indexOf(marker);
      return idx >= 0 ? fullName.slice(idx + marker.length) : fullName;
    };

    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.found?.name) {
          const key = resolveKeyFromFullName(row.found.name);
          result.set(key, {
            exists: true,
            data: decodeRestDocument(row.found),
            updateTime: row.found.updateTime,
          });
        } else if (typeof row?.missing === 'string' && row.missing) {
          const key = resolveKeyFromFullName(row.missing);
          result.set(key, { exists: false });
        }
      }
    }

    for (const t of targets) {
      const key = `${t.collectionName}/${t.docId}`;
      if (!result.has(key)) {
        result.set(key, { exists: false });
      }
    }
    return result;
  }

  private async runStructuredFilterQuery(
    collectionId: string,
    filters: Array<{ fieldPath: string; stringValue: string }>,
    limitCount = 10,
    transaction?: string
  ): Promise<Array<Record<string, any>>> {
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:runQuery`
    );
    const fieldFilters = filters.map((f) => ({
      fieldFilter: {
        field: { fieldPath: f.fieldPath },
        op: 'EQUAL',
        value: { stringValue: f.stringValue },
      },
    }));
    const where =
      fieldFilters.length === 1
        ? fieldFilters[0]
        : {
            compositeFilter: {
              op: 'AND',
              filters: fieldFilters,
            },
          };

    const payload: Record<string, any> = {
      structuredQuery: {
        from: [{ collectionId }],
        where,
        limit: limitCount,
      },
    };
    if (transaction) {
      payload.transaction = transaction;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const rows = JSON.parse(rawText) as Array<{
      document?: { name?: string; fields?: Record<string, any> };
    }>;
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => Boolean(r?.document))
      .map((r) => decodeRestDocument(r.document!));
  }

  private async commitWrites(
    writes: RestCommitWriteSpec[],
    transaction?: string
  ): Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }> {
    const commitUrl = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:commit`
    );
    const dbRoot = this.getRawDbRoot();

    const formattedWrites = writes.map((w) => {
      const encodedFields: Record<string, any> = {};
      for (const [k, v] of Object.entries(w.fields)) {
        if (v !== undefined) {
          encodedFields[k] = encodeRestFieldValue(v);
        }
      }
      const writeObj: Record<string, any> = {
        update: {
          name: `${dbRoot}/documents/${w.collectionName}/${w.docId}`,
          fields: encodedFields,
        },
      };
      if (w.updateMaskFields && w.updateMaskFields.length > 0) {
        writeObj.updateMask = { fieldPaths: w.updateMaskFields };
      }
      if (w.serverTimestampFields && w.serverTimestampFields.length > 0) {
        writeObj.updateTransforms = w.serverTimestampFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: 'REQUEST_TIME',
        }));
      }
      if (w.currentDocument) {
        writeObj.currentDocument = w.currentDocument;
      }
      return writeObj;
    });

    const body: Record<string, any> = { writes: formattedWrites };
    if (transaction) {
      body.transaction = transaction;
    }

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      return {
        ok: false,
        status: res.status,
        errorCode: err.errorCode,
        errorMessage: err.message,
      };
    }
    return { ok: true, status: res.status };
  }

  private isRetryableAbortError(status?: number, errorCode?: string, message?: string): boolean {
    const codeUpper = String(errorCode || '').toUpperCase();
    const msgUpper = String(message || '').toUpperCase();
    if (codeUpper === 'ABORTED') return true;
    if (status === 409 && (msgUpper.includes('ABORTED') || msgUpper.includes('CONTENTION'))) {
      return true;
    }
    return msgUpper.includes('ABORTED');
  }

  private async runRestTransaction<T>(
    fn: (
      txId: string
    ) => Promise<
      | { action: 'abort'; result: T }
      | {
          action: 'commit';
          result: T;
          writes: RestCommitWriteSpec[];
          onPreconditionConflict?: () => T;
        }
    >,
    maxAttempts = 4
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const txId = await this.beginTransaction();
      try {
        const plan = await fn(txId);
        if (plan.action === 'abort' || plan.writes.length === 0) {
          await this.rollbackTransaction(txId);
          return plan.result;
        }

        const commitRes = await this.commitWrites(plan.writes, txId);
        if (commitRes.ok) {
          return plan.result;
        }

        await this.rollbackTransaction(txId);

        if (
          this.isRetryableAbortError(
            commitRes.status,
            commitRes.errorCode,
            commitRes.errorMessage
          )
        ) {
          lastError = new Error(
            `${commitRes.errorCode || 'ABORTED'}: ${commitRes.errorMessage || 'Transaction aborted due to concurrency conflict'}`
          );
          if (attempt < maxAttempts) {
            const backoffMs = Math.min(400, 30 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 25);
            await new Promise((r) => setTimeout(r, backoffMs));
            continue;
          }
          throw lastError;
        }

        if (
          (commitRes.errorCode === 'ALREADY_EXISTS' ||
            commitRes.errorCode === 'FAILED_PRECONDITION') &&
          plan.onPreconditionConflict
        ) {
          return plan.onPreconditionConflict();
        }

        throw new Error(
          `${commitRes.errorCode || 'COMMIT_FAILED'}: ${commitRes.errorMessage || `HTTP ${commitRes.status}`}`
        );
      } catch (err) {
        await this.rollbackTransaction(txId);
        const msg = err instanceof Error ? err.message : String(err || '');
        if (this.isRetryableAbortError(undefined, undefined, msg)) {
          lastError = err;
          if (attempt < maxAttempts) {
            const backoffMs = Math.min(400, 30 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 25);
            await new Promise((r) => setTimeout(r, backoffMs));
            continue;
          }
        }
        throw err;
      }
    }
    throw lastError || new Error('ABORTED: Firestore REST transaction retries exhausted.');
  }

  public async getUserAccountStatus(
    uid: string
  ): Promise<{ exists: boolean; accountStatus: string; name?: string; email?: string }> {
    const docSnap = await this.getDocument('users', uid);
    if (!docSnap.exists || !docSnap.data) {
      return { exists: false, accountStatus: 'active' };
    }
    return {
      exists: true,
      accountStatus: String(docSnap.data.accountStatus || 'active').trim().toLowerCase(),
      name: String(docSnap.data.name || docSnap.data.displayName || '').trim(),
      email: String(docSnap.data.email || '').trim().toLowerCase(),
    };
  }

  public async submitManualDeposit(
    params: SubmitManualDepositParams
  ): Promise<SubmitManualDepositResult> {
    const fingerprint = sha256Hex(
      `${params.resellerUid}|${params.paymentMethod}|${bdtToPoishaExact(params.amountBdt)}|${params.trxHash}|${params.senderMobile}`
    );
    const idemId = params.idempotencyKey
      ? buildWalletDepositIdemId('submit', params.resellerUid, params.idempotencyKey)
      : '';
    const nowIso = new Date().toISOString();

    return this.runRestTransaction<SubmitManualDepositResult>(async (txId) => {
      const batchTargets: Array<{ collectionName: string; docId: string }> = [
        { collectionName: 'walletDeposits', docId: params.depositId },
        { collectionName: 'walletTrxLocks', docId: params.trxLockId },
      ];
      if (idemId) {
        batchTargets.push({ collectionName: 'walletDepositIdempotency', docId: idemId });
      }

      const [batchSnaps, ownDeposits, ownOrders] = await Promise.all([
        this.batchGetDocuments(batchTargets, txId),
        this.runStructuredFilterQuery(
          'walletDeposits',
          [
            { fieldPath: 'resellerUid', stringValue: params.resellerUid },
            { fieldPath: 'transactionId', stringValue: params.normalizedTrxId },
          ],
          10,
          txId
        ),
        this.runStructuredFilterQuery(
          'orders',
          [
            { fieldPath: 'ownerUid', stringValue: params.resellerUid },
            { fieldPath: 'deliveryChargeTransactionId', stringValue: params.normalizedTrxId },
          ],
          10,
          txId
        ),
      ]);

      const existingDeposit = batchSnaps.get(`walletDeposits/${params.depositId}`) || { exists: false };
      const existingLock = batchSnaps.get(`walletTrxLocks/${params.trxLockId}`) || { exists: false };
      const existingIdem = idemId
        ? batchSnaps.get(`walletDepositIdempotency/${idemId}`) || { exists: false }
        : { exists: false };

      if (existingIdem.exists && existingIdem.data) {
        if (
          existingIdem.data.requestFingerprint &&
          existingIdem.data.requestFingerprint !== fingerprint
        ) {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন ডিপোজিট তথ্য পাঠানো হয়েছে।',
            },
          };
        }
        const prevMap = await this.batchGetDocuments(
          [{ collectionName: 'walletDeposits', docId: String(existingIdem.data.targetId || '') }],
          txId
        );
        const prevDep = prevMap.get(`walletDeposits/${String(existingIdem.data.targetId || '')}`);
        if (prevDep?.exists && prevDep.data) {
          return {
            action: 'abort',
            result: {
              ok: true,
              statusCode: 200,
              deduplicated: true,
              deposit: {
                ...(prevDep.data as unknown as WalletDepositRequestRecord),
                createdAt: toIsoSafe(prevDep.data.createdAt) || nowIso,
                updatedAt: toIsoSafe(prevDep.data.updatedAt) || nowIso,
              },
            },
          };
        }
      }

      if (existingDeposit.exists) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_DEPOSIT_ID',
            messageBn: 'ডিপোজিট আইডি ইতিমধ্যে বিদ্যমান। অনুগ্রহ করে আবার চেষ্টা করুন।',
          },
        };
      }

      if (existingLock.exists && existingLock.data && String(existingLock.data.status || '') !== 'rejected') {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে ব্যবহৃত হয়েছে। একই TrxID দিয়ে একাধিক ডিপোজিট গ্রহণযোগ্য নয়।`,
          },
        };
      }

      for (const d of ownDeposits) {
        if (String(d.status || '') !== 'rejected') {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'DUPLICATE_TRANSACTION_ID',
              messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে আপনার অন্য একটি ডিপোজিটে ব্যবহৃত হয়েছে।`,
            },
          };
        }
      }
      for (const o of ownOrders) {
        if (String(o.paymentVerificationStatus || '') !== 'rejected') {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'DUPLICATE_TRANSACTION_ID',
              messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিপূর্বে আপনার একটি অর্ডার পেমেন্টে ব্যবহৃত হয়েছে।`,
            },
          };
        }
      }

      const amountBdt = poishaToBdtExact(bdtToPoishaExact(params.amountBdt));
      const depositFields: Record<string, any> = {
        depositId: params.depositId,
        resellerUid: params.resellerUid,
        resellerName: params.resellerName,
        resellerEmail: params.resellerEmail,
        amountBdt,
        currency: 'BDT',
        paymentMethod: params.paymentMethod,
        receivingNumber: params.receivingNumber,
        accountType: params.accountType,
        senderMobile: params.senderMobile,
        transactionId: params.normalizedTrxId,
        normalizedTransactionId: params.normalizedTrxId,
        trxHash: params.trxHash,
        trxLockId: params.trxLockId,
        note: params.note,
        status: 'pending_verification',
        debtOffsetAppliedBdt: 0,
        netBalanceAddedBdt: 0,
        balanceAfterBdt: 0,
        adminNote: '',
        processedBy: '',
        processedByEmail: '',
        ledgerTransactionId: '',
        verifiedOrRejectedAt: '',
      };

      const lockFields: Record<string, any> = {
        lockId: params.trxLockId,
        trxHash: params.trxHash,
        trxPreview: maskTrxPreview(params.normalizedTrxId),
        resellerUid: params.resellerUid,
        depositId: params.depositId,
        sourceType: 'manual_deposit',
        status: 'pending_verification',
        amountBdt,
        paymentMethod: params.paymentMethod,
      };

      const writes: RestCommitWriteSpec[] = [
        {
          collectionName: 'walletDeposits',
          docId: params.depositId,
          fields: depositFields,
          serverTimestampFields: ['createdAt', 'updatedAt'],
          currentDocument: { exists: false },
        },
        existingLock.exists
          ? {
              collectionName: 'walletTrxLocks',
              docId: params.trxLockId,
              fields: lockFields,
              updateMaskFields: Object.keys(lockFields),
              serverTimestampFields: ['updatedAt'],
              currentDocument: { updateTime: existingLock.updateTime },
            }
          : {
              collectionName: 'walletTrxLocks',
              docId: params.trxLockId,
              fields: lockFields,
              serverTimestampFields: ['createdAt', 'updatedAt'],
              currentDocument: { exists: false },
            },
      ];

      if (idemId) {
        writes.push({
          collectionName: 'walletDepositIdempotency',
          docId: idemId,
          fields: {
            idemId,
            scope: 'submit',
            actorUid: params.resellerUid,
            targetId: params.depositId,
            requestFingerprint: fingerprint,
          },
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        });
      }

      return {
        action: 'commit',
        writes,
        onPreconditionConflict: () => ({
          ok: false,
          statusCode: 409,
          errorCode: 'DUPLICATE_TRANSACTION_ID',
          messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে ব্যবহৃত হয়েছে। একই TrxID পুনরায় জমা দেওয়া যাবে না।`,
        }),
        result: {
          ok: true,
          statusCode: 201,
          deposit: {
            ...(depositFields as unknown as WalletDepositRequestRecord),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        },
      };
    });
  }

  public async verifyManualDepositByAdmin(
    params: VerifyManualDepositParams
  ): Promise<VerifyManualDepositResult> {
    const cleanNote = String(params.adminNote || '').trim().slice(0, 240);
    if (params.decision === 'rejected' && cleanNote.length < 3) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_REJECTION_REASON',
        messageBn: 'ডিপোজিট প্রত্যাখ্যান (Reject) করার কারণ কমপক্ষে ৩ অক্ষরে লিখুন।',
      };
    }

    const nowIso = new Date().toISOString();
    const idemId = params.idempotencyKey
      ? buildWalletDepositIdemId('verify', params.adminUid, params.idempotencyKey)
      : '';
    const ledgerTxnId = `DEPOSIT-${params.depositId}`;

    return this.runRestTransaction<VerifyManualDepositResult>(async (txId) => {
      const initialTargets: Array<{ collectionName: string; docId: string }> = [
        { collectionName: 'walletDeposits', docId: params.depositId },
        { collectionName: 'walletTransactions', docId: ledgerTxnId },
      ];
      if (idemId) {
        initialTargets.push({ collectionName: 'walletDepositIdempotency', docId: idemId });
      }

      const initialSnaps = await this.batchGetDocuments(initialTargets, txId);
      const idemSnap = idemId
        ? initialSnaps.get(`walletDepositIdempotency/${idemId}`) || { exists: false }
        : { exists: false };

      if (idemSnap.exists && idemSnap.data) {
        if (
          idemSnap.data.requestFingerprint &&
          idemSnap.data.requestFingerprint !== `${params.depositId}:${params.decision}`
        ) {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন সিদ্ধান্ত পাঠানো হয়েছে।',
            },
          };
        }
        return {
          action: 'abort',
          result: {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            messageBn: 'এই ডিপোজিট যাচাইকরণ অনুরোধটি ইতিমধ্যে প্রসেস করা হয়েছে।',
          },
        };
      }

      const depSnap = initialSnaps.get(`walletDeposits/${params.depositId}`) || { exists: false };
      if (!depSnap.exists || !depSnap.data) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 404,
            errorCode: 'DEPOSIT_NOT_FOUND',
            messageBn: 'ডিপোজিট রিকোয়েস্ট খুঁজে পাওয়া যায়নি।',
          },
        };
      }

      const depData = depSnap.data;
      const currentStatus = String(depData.status || '');
      if (currentStatus !== 'pending_verification') {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 409,
            errorCode: 'DEPOSIT_ALREADY_PROCESSED',
            messageBn: `এই ডিপোজিট রিকোয়েস্টটি ইতিমধ্যে "${currentStatus}" হিসেবে নিষ্পত্তি হয়েছে।`,
          },
        };
      }

      const targetResellerUid = String(depData.resellerUid || '').trim();
      const depositPoisha = bdtToPoishaExact(Number(depData.amountBdt || 0));
      if (!targetResellerUid || depositPoisha < 100 || depositPoisha > bdtToPoishaExact(500000)) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 400,
            errorCode: 'INVALID_DEPOSIT_RECORD',
            messageBn: 'ডিপোজিট রেকর্ডে বৈধ ইউজার বা টাকার পরিমাণ পাওয়া যায়নি।',
          },
        };
      }
      const depositAmountBdt = poishaToBdtExact(depositPoisha);

      const normalizedTrx = normalizeDepositTrxId(
        String(depData.normalizedTransactionId || depData.transactionId || '')
      );
      if (normalizedTrx.length < 4) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 400,
            errorCode: 'INVALID_TRX_ID',
            messageBn: 'ডিপোজিটে বৈধ Transaction ID নেই।',
          },
        };
      }

      const trxHash = String(depData.trxHash || hashNormalizedTrxId(normalizedTrx));
      const trxLockId = String(depData.trxLockId || buildWalletTrxLockId(trxHash));
      const auditLogId = `AUD-DEP-${sha256Hex(`${params.depositId}:${params.decision}:${Date.now()}:${Math.random()}`).slice(0, 24)}`;

      const secondaryTargets: Array<{ collectionName: string; docId: string }> = [
        { collectionName: 'walletTrxLocks', docId: trxLockId },
      ];
      if (params.decision === 'verified') {
        secondaryTargets.push({ collectionName: 'resellerWallets', docId: targetResellerUid });
      }

      const secondarySnaps = await this.batchGetDocuments(secondaryTargets, txId);
      const lockSnap = secondarySnaps.get(`walletTrxLocks/${trxLockId}`) || { exists: false };

      if (params.decision === 'rejected') {
        const finalNote = cleanNote || 'ট্রানজেকশন আইডি ভেরিফিকেশনে মেলেনি।';
        const depUpdateFields = {
          status: 'rejected',
          adminNote: finalNote,
          processedBy: params.adminUid,
          processedByEmail: params.adminEmail,
          verifiedOrRejectedAt: nowIso,
        };
        const writes: RestCommitWriteSpec[] = [
          {
            collectionName: 'walletDeposits',
            docId: params.depositId,
            fields: depUpdateFields,
            updateMaskFields: Object.keys(depUpdateFields),
            serverTimestampFields: ['updatedAt'],
            currentDocument: depSnap.updateTime ? { updateTime: depSnap.updateTime } : { exists: true },
          },
          {
            collectionName: 'adminAuditLogs',
            docId: auditLogId,
            fields: buildAdminAuditLogDoc({
              logId: auditLogId,
              actionType: 'wallet_deposit_rejected',
              adminUid: params.adminUid,
              adminEmail: params.adminEmail,
              targetCollection: 'walletDeposits',
              targetId: params.depositId,
              summaryBn: `ডিপোজিট #${params.depositId} প্রত্যাখ্যাত (৳${depositAmountBdt}): ${finalNote}`,
              details: {
                depositId: params.depositId,
                resellerUid: targetResellerUid,
                amountBdt: depositAmountBdt,
                decision: 'rejected',
                adminNote: finalNote,
              },
              createdAtValue: undefined,
            }),
            serverTimestampFields: ['createdAt'],
            currentDocument: { exists: false },
          },
        ];

        if (lockSnap.exists && String(lockSnap.data?.depositId || '') === params.depositId) {
          writes.push({
            collectionName: 'walletTrxLocks',
            docId: trxLockId,
            fields: { status: 'rejected' },
            updateMaskFields: ['status'],
            serverTimestampFields: ['updatedAt'],
            currentDocument: lockSnap.updateTime ? { updateTime: lockSnap.updateTime } : { exists: true },
          });
        }
        if (idemId) {
          writes.push({
            collectionName: 'walletDepositIdempotency',
            docId: idemId,
            fields: {
              idemId,
              scope: 'verify',
              actorUid: params.adminUid,
              targetId: params.depositId,
              requestFingerprint: `${params.depositId}:rejected`,
            },
            serverTimestampFields: ['createdAt'],
            currentDocument: { exists: false },
          });
        }

        return {
          action: 'commit',
          writes,
          onPreconditionConflict: () => ({
            ok: false,
            statusCode: 409,
            errorCode: 'CONCURRENCY_CONFLICT',
            messageBn: 'একই সময়ে ডিপোজিট তথ্য পরিবর্তিত হয়েছে। অনুগ্রহ করে রিফ্রেশ করে যাচাই করুন।',
          }),
          result: {
            ok: true,
            statusCode: 200,
            deposit: {
              ...(depData as unknown as WalletDepositRequestRecord),
              ...depUpdateFields,
              status: 'rejected',
              createdAt: toIsoSafe(depData.createdAt) || nowIso,
              updatedAt: nowIso,
            },
            ledgerTransaction: null,
            messageBn: `ডিপোজিট #${params.depositId} প্রত্যাখ্যান করা হয়েছে।`,
          },
        };
      }

      // VERIFIED branch: transactional checks + atomic credit
      const existingLedgerSnap = initialSnaps.get(`walletTransactions/${ledgerTxnId}`) || { exists: false };
      if (existingLedgerSnap.exists) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_LEDGER_ENTRY',
            messageBn: 'এই ডিপোজিটের লেজার এন্ট্রি ইতিমধ্যে তৈরি হয়েছে।',
          },
        };
      }

      if (
        lockSnap.exists &&
        lockSnap.data &&
        String(lockSnap.data.depositId || '') !== params.depositId &&
        String(lockSnap.data.status || '') !== 'rejected'
      ) {
        return {
          action: 'abort',
          result: {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `সতর্কতা: এই Transaction ID (${normalizedTrx}) ইতিমধ্যে অন্য ডিপোজিটে (${String(lockSnap.data.depositId || '')}) ব্যবহৃত হয়েছে!`,
          },
        };
      }

      const [legacyDeposits, legacyOrders] = await Promise.all([
        this.runStructuredFilterQuery(
          'walletDeposits',
          [{ fieldPath: 'transactionId', stringValue: normalizedTrx }],
          10,
          txId
        ),
        this.runStructuredFilterQuery(
          'orders',
          [{ fieldPath: 'deliveryChargeTransactionId', stringValue: normalizedTrx }],
          10,
          txId
        ),
      ]);

      for (const d of legacyDeposits) {
        const id = String(d.depositId || d.__docId || '');
        if (id && id !== params.depositId && String(d.status || '') !== 'rejected') {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'LEGACY_DUPLICATE_TRANSACTION_ID',
              messageBn: `লিগ্যাসি TrxID সতর্কতা: এই Transaction ID (${normalizedTrx}) পূর্বে ডিপোজিট #${id}-এ ব্যবহৃত হয়েছে!`,
            },
          };
        }
      }
      for (const o of legacyOrders) {
        if (String(o.paymentVerificationStatus || '') !== 'rejected') {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'LEGACY_ORDER_DUPLICATE_TRANSACTION_ID',
              messageBn: `লিগ্যাসি TrxID সতর্কতা: এই Transaction ID (${normalizedTrx}) পূর্বে একটি অর্ডারে ব্যবহৃত হয়েছে!`,
            },
          };
        }
      }

      const walletSnap = secondarySnaps.get(`resellerWallets/${targetResellerUid}`) || { exists: false };
      const baseWallet =
        walletSnap.exists && walletSnap.data
          ? { ...buildInitialWalletFields(targetResellerUid), ...walletSnap.data }
          : buildInitialWalletFields(targetResellerUid);
      delete baseWallet.__docId;

      const calc = computeDebtOffsetAndBalances({
        prevAvailableBdt: Number(baseWallet.availableBalanceBdt || 0),
        prevOutstandingReturnBdt: Number(baseWallet.outstandingReturnChargesBdt || 0),
        prevTotalAdjustedBdt: Number(baseWallet.totalAdjustedBdt || 0),
        prevTotalDepositsBdt: Number(baseWallet.totalDepositsBdt || 0),
        depositAmountPoisha: depositPoisha,
      });

      const walletWriteFields: Record<string, any> = {
        ...baseWallet,
        resellerUid: targetResellerUid,
        ownerUid: targetResellerUid,
        hasWalletDocument: true,
        availableBalanceBdt: calc.nextAvailableBalanceBdt,
        outstandingReturnChargesBdt: calc.nextOutstandingReturnChargesBdt,
        totalAdjustedBdt: calc.nextTotalAdjustedBdt,
        totalDepositsBdt: calc.nextTotalDepositsBdt,
        currency: 'BDT',
      };

      const descParts: string[] = [
        `ওয়ালেট ডিপোজিট / ব্যালেন্স অ্যাড ৳${depositAmountBdt} (${String(depData.paymentMethod || 'bkash').toUpperCase()} TrxID: ${normalizedTrx})`,
      ];
      if (calc.debtOffsetAppliedBdt > 0) {
        descParts.push(`বকেয়া রিটার্ন দায় সমন্বয় -৳${calc.debtOffsetAppliedBdt}`);
      }
      descParts.push(
        `ব্যবহারযোগ্য ব্যালেন্স: ${
          calc.nextAvailableBalanceBdt < 0
            ? `-৳${Math.abs(calc.nextAvailableBalanceBdt)}`
            : `৳${calc.nextAvailableBalanceBdt}`
        }`
      );

      const ledgerFields: Record<string, any> = {
        transactionId: ledgerTxnId,
        resellerUid: targetResellerUid,
        orderId: '',
        withdrawalRequestId: '',
        type: 'wallet_deposit',
        direction: 'credit',
        amount: depositAmountBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        currency: 'BDT',
        status: 'completed',
        description: descParts.join(' | ').slice(0, 400),
        processedBy: params.adminUid,
        idempotencyKey: `idem_dep_${params.depositId}`,
      };

      const finalAdminNote = cleanNote || 'ডিপোজিট ভেরিফাইড ও ওয়ালেটে যুক্ত হয়েছে।';
      const depUpdateFields: Record<string, any> = {
        status: 'verified',
        debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
        netBalanceAddedBdt: calc.netBalanceAddedBdt,
        balanceAfterBdt: calc.nextAvailableBalanceBdt,
        adminNote: finalAdminNote,
        processedBy: params.adminUid,
        processedByEmail: params.adminEmail,
        ledgerTransactionId: ledgerTxnId,
        trxLockId,
        trxHash,
        normalizedTransactionId: normalizedTrx,
        verifiedOrRejectedAt: nowIso,
      };

      const writes: RestCommitWriteSpec[] = [
        {
          collectionName: 'resellerWallets',
          docId: targetResellerUid,
          fields: walletWriteFields,
          updateMaskFields: walletSnap.exists ? Object.keys(walletWriteFields) : undefined,
          serverTimestampFields: ['updatedAt'],
          currentDocument: walletSnap.exists
            ? walletSnap.updateTime
              ? { updateTime: walletSnap.updateTime }
              : { exists: true }
            : { exists: false },
        },
        {
          collectionName: 'walletTransactions',
          docId: ledgerTxnId,
          fields: ledgerFields,
          serverTimestampFields: ['createdAt', 'updatedAt'],
          currentDocument: { exists: false },
        },
        {
          collectionName: 'walletDeposits',
          docId: params.depositId,
          fields: depUpdateFields,
          updateMaskFields: Object.keys(depUpdateFields),
          serverTimestampFields: ['updatedAt'],
          currentDocument: depSnap.updateTime ? { updateTime: depSnap.updateTime } : { exists: true },
        },
        lockSnap.exists
          ? {
              collectionName: 'walletTrxLocks',
              docId: trxLockId,
              fields: {
                lockId: trxLockId,
                trxHash,
                trxPreview: maskTrxPreview(normalizedTrx),
                resellerUid: targetResellerUid,
                depositId: params.depositId,
                sourceType: 'manual_deposit',
                status: 'verified',
                amountBdt: depositAmountBdt,
                paymentMethod: String(depData.paymentMethod || 'bkash'),
              },
              updateMaskFields: [
                'lockId',
                'trxHash',
                'trxPreview',
                'resellerUid',
                'depositId',
                'sourceType',
                'status',
                'amountBdt',
                'paymentMethod',
              ],
              serverTimestampFields: ['updatedAt'],
              currentDocument: lockSnap.updateTime ? { updateTime: lockSnap.updateTime } : { exists: true },
            }
          : {
              collectionName: 'walletTrxLocks',
              docId: trxLockId,
              fields: {
                lockId: trxLockId,
                trxHash,
                trxPreview: maskTrxPreview(normalizedTrx),
                resellerUid: targetResellerUid,
                depositId: params.depositId,
                sourceType: 'manual_deposit',
                status: 'verified',
                amountBdt: depositAmountBdt,
                paymentMethod: String(depData.paymentMethod || 'bkash'),
              },
              serverTimestampFields: ['createdAt', 'updatedAt'],
              currentDocument: { exists: false },
            },
        {
          collectionName: 'adminAuditLogs',
          docId: auditLogId,
          fields: buildAdminAuditLogDoc({
            logId: auditLogId,
            actionType: 'wallet_deposit_verified',
            adminUid: params.adminUid,
            adminEmail: params.adminEmail,
            targetCollection: 'walletDeposits',
            targetId: params.depositId,
            summaryBn: `ডিপোজিট #${params.depositId} ভেরিফাইড (৳${depositAmountBdt}, বকেয়া সমন্বয়: ৳${calc.debtOffsetAppliedBdt}, যোগকৃত: ৳${calc.netBalanceAddedBdt})`,
            details: {
              depositId: params.depositId,
              resellerUid: targetResellerUid,
              amountBdt: depositAmountBdt,
              decision: 'verified',
              debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
              netBalanceAddedBdt: calc.netBalanceAddedBdt,
              balanceAfterBdt: calc.nextAvailableBalanceBdt,
            },
            createdAtValue: undefined,
          }),
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        },
      ];

      if (idemId) {
        writes.push({
          collectionName: 'walletDepositIdempotency',
          docId: idemId,
          fields: {
            idemId,
            scope: 'verify',
            actorUid: params.adminUid,
            targetId: params.depositId,
            requestFingerprint: `${params.depositId}:verified`,
          },
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        });
      }

      return {
        action: 'commit',
        writes,
        onPreconditionConflict: () => ({
          ok: false,
          statusCode: 409,
          errorCode: 'CONCURRENCY_CONFLICT',
          messageBn: 'একই সময়ে ডিপোজিট তথ্য পরিবর্তিত হয়েছে। অনুগ্রহ করে রিফ্রেশ করে যাচাই করুন।',
        }),
        result: {
          ok: true,
          statusCode: 200,
          deposit: {
            ...(depData as unknown as WalletDepositRequestRecord),
            ...depUpdateFields,
            status: 'verified',
            createdAt: toIsoSafe(depData.createdAt) || nowIso,
            updatedAt: nowIso,
          },
          wallet: {
            ...(walletWriteFields as unknown as ResellerWalletRecord),
            updatedAt: nowIso,
          },
          ledgerTransaction: {
            ...(ledgerFields as unknown as WalletTransactionRecord),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          messageBn: `ডিপোজিট #${params.depositId} সফলভাবে ভেরিফাই ও ওয়ালেটে যুক্ত হয়েছে।`,
        },
      };
    });
  }

  public async adjustResellerWalletByAdmin(
    params: AdjustResellerWalletParams
  ): Promise<AdjustResellerWalletResult> {
    const cleanReason = String(params.reason || '').trim().slice(0, 300);
    if (cleanReason.length < 3) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_REASON',
        messageBn: 'ওয়ালেট সমন্বয়ের সুনির্দিষ্ট কারণ (কমপক্ষে ৩ অক্ষর) লিখুন।',
      };
    }

    const amountPoisha = bdtToPoishaExact(params.amountBdt);
    if (amountPoisha < 100 || amountPoisha > bdtToPoishaExact(5000000)) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_AMOUNT',
        messageBn: 'সঠিক টাকার পরিমাণ দিন (৳১ থেকে ৳৫০,০০,০০০)।',
      };
    }
    const amountBdt = poishaToBdtExact(amountPoisha);

    const idemId = buildWalletDepositIdemId('adjust', params.resellerUid, params.idempotencyKey);
    const fingerprint = sha256Hex(
      `${params.resellerUid}|${params.direction}|${amountPoisha}|${cleanReason}`
    );
    const nowIso = new Date().toISOString();

    return this.runRestTransaction<AdjustResellerWalletResult>(async (txId) => {
      const snaps = await this.batchGetDocuments(
        [
          { collectionName: 'walletDepositIdempotency', docId: idemId },
          { collectionName: 'walletTransactions', docId: params.transactionId },
          { collectionName: 'resellerWallets', docId: params.resellerUid },
        ],
        txId
      );

      const idemSnap = snaps.get(`walletDepositIdempotency/${idemId}`) || { exists: false };
      const existingLedgerSnap = snaps.get(`walletTransactions/${params.transactionId}`) || { exists: false };
      const walletSnap = snaps.get(`resellerWallets/${params.resellerUid}`) || { exists: false };

      if (idemSnap.exists && idemSnap.data) {
        if (idemSnap.data.requestFingerprint && idemSnap.data.requestFingerprint !== fingerprint) {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন ওয়ালেট সমন্বয় পাঠানো হয়েছে।',
            },
          };
        }
        return {
          action: 'abort',
          result: {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            wallet: walletSnap.exists && walletSnap.data
              ? ({ ...(walletSnap.data as ResellerWalletRecord), updatedAt: nowIso })
              : undefined,
            messageBn: 'এই ওয়ালেট সমন্বয় অনুরোধটি ইতিমধ্যে সম্পন্ন হয়েছে।',
          },
        };
      }
      if (existingLedgerSnap.exists) {
        return {
          action: 'abort',
          result: {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            wallet: walletSnap.exists && walletSnap.data
              ? ({ ...(walletSnap.data as ResellerWalletRecord), updatedAt: nowIso })
              : undefined,
            messageBn: 'এই ওয়ালেট সমন্বয় অনুরোধটি ইতিমধ্যে সম্পন্ন হয়েছে।',
          },
        };
      }

      const baseWallet =
        walletSnap.exists && walletSnap.data
          ? { ...buildInitialWalletFields(params.resellerUid), ...walletSnap.data }
          : buildInitialWalletFields(params.resellerUid);
      delete baseWallet.__docId;

      const prevAvailPoisha = bdtToPoishaExact(Number(baseWallet.availableBalanceBdt || 0));
      const prevAdjPoisha = bdtToPoishaExact(Number(baseWallet.totalAdjustedBdt || 0));

      let nextAvailPoisha = prevAvailPoisha;
      let nextAdjPoisha = prevAdjPoisha;
      if (params.direction === 'credit') {
        nextAvailPoisha += amountPoisha;
        nextAdjPoisha += amountPoisha;
      } else {
        if (prevAvailPoisha < amountPoisha) {
          return {
            action: 'abort',
            result: {
              ok: false,
              statusCode: 400,
              errorCode: 'INSUFFICIENT_WALLET_BALANCE',
              messageBn: `রিসেলারের পর্যাপ্ত ব্যালেন্স নেই (বর্তমান ব্যালেন্স: ৳${poishaToBdtExact(prevAvailPoisha)}, কর্তন করতে চাওয়া হয়েছে: ৳${amountBdt})।`,
            },
          };
        }
        nextAvailPoisha -= amountPoisha;
        nextAdjPoisha -= amountPoisha;
      }

      const nextAvailableBalanceBdt = poishaToBdtExact(nextAvailPoisha);
      const walletWriteFields: Record<string, any> = {
        ...baseWallet,
        resellerUid: params.resellerUid,
        ownerUid: params.resellerUid,
        hasWalletDocument: true,
        availableBalanceBdt: nextAvailableBalanceBdt,
        totalAdjustedBdt: poishaToBdtExact(nextAdjPoisha),
        currency: 'BDT',
      };

      const ledgerFields: Record<string, any> = {
        transactionId: params.transactionId,
        resellerUid: params.resellerUid,
        orderId: '',
        withdrawalRequestId: '',
        type: 'admin_manual_adjustment',
        direction: params.direction,
        amount: amountBdt,
        balanceAfterBdt: nextAvailableBalanceBdt,
        currency: 'BDT',
        status: 'completed',
        description: `অ্যাডমিন সমন্বয় (${params.direction === 'credit' ? 'যোগ' : 'কর্তন'}): ${cleanReason}`.slice(0, 400),
        processedBy: params.adminUid,
        idempotencyKey: `idem_${params.transactionId}`,
      };

      const auditLogId = `AUD-ADJ-${sha256Hex(`${params.transactionId}:${Date.now()}:${Math.random()}`).slice(0, 24)}`;
      const writes: RestCommitWriteSpec[] = [
        {
          collectionName: 'resellerWallets',
          docId: params.resellerUid,
          fields: walletWriteFields,
          updateMaskFields: walletSnap.exists ? Object.keys(walletWriteFields) : undefined,
          serverTimestampFields: ['updatedAt'],
          currentDocument: walletSnap.exists
            ? walletSnap.updateTime
              ? { updateTime: walletSnap.updateTime }
              : { exists: true }
            : { exists: false },
        },
        {
          collectionName: 'walletTransactions',
          docId: params.transactionId,
          fields: ledgerFields,
          serverTimestampFields: ['createdAt', 'updatedAt'],
          currentDocument: { exists: false },
        },
        {
          collectionName: 'adminAuditLogs',
          docId: auditLogId,
          fields: buildAdminAuditLogDoc({
            logId: auditLogId,
            actionType: 'wallet_adjusted',
            adminUid: params.adminUid,
            adminEmail: params.adminEmail,
            targetCollection: 'resellerWallets',
            targetId: params.resellerUid,
            summaryBn: `রিসেলার ওয়ালেট সমন্বয় (${params.direction === 'credit' ? '+' : '-'}৳${amountBdt}): ${cleanReason}`,
            details: {
              resellerUid: params.resellerUid,
              amountBdt,
              direction: params.direction,
              reason: cleanReason,
              transactionId: params.transactionId,
            },
            createdAtValue: undefined,
          }),
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        },
        {
          collectionName: 'walletDepositIdempotency',
          docId: idemId,
          fields: {
            idemId,
            scope: 'adjust',
            actorUid: params.resellerUid,
            targetId: params.transactionId,
            requestFingerprint: fingerprint,
          },
          serverTimestampFields: ['createdAt'],
          currentDocument: { exists: false },
        },
      ];

      return {
        action: 'commit',
        writes,
        onPreconditionConflict: () => ({
          ok: true,
          statusCode: 200,
          deduplicated: true,
          messageBn: 'এই ওয়ালেট সমন্বয় অনুরোধটি ইতিমধ্যে সম্পন্ন হয়েছে।',
        }),
        result: {
          ok: true,
          statusCode: 200,
          wallet: {
            ...(walletWriteFields as unknown as ResellerWalletRecord),
            updatedAt: nowIso,
          },
          ledgerTransaction: {
            ...(ledgerFields as unknown as WalletTransactionRecord),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          messageBn: `ওয়ালেট সফলভাবে সমন্বয় করা হয়েছে (${params.direction === 'credit' ? '+' : '-'}৳${amountBdt})।`,
        },
      };
    });
  }

  public async settleVerifiedZiniPayWalletDeposit(
    _params: SettleZiniPayWalletDepositParams
  ): Promise<SettleZiniPayWalletDepositResult> {
    return {
      ok: false,
      statusCode: 503,
      errorCode: 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE',
      messageBn:
        'ZiniPay অটোমেটিক ওয়ালেট ডিপোজিট বর্তমানে নিষ্ক্রিয় (Live Server Firestore Admin অ্যাক্সেস নেই)। অনুগ্রহ করে ম্যানুয়াল bKash/Nagad/Rocket ডিপোজিট ব্যবহার করুন।',
    };
  }
}

export function createRestTokenWalletDepositBackend(options: {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  idToken?: string;
}): RestTokenWalletDepositBackend {
  return new RestTokenWalletDepositBackend(options);
}

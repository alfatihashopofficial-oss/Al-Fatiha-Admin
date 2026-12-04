import crypto from 'node:crypto';
import { FieldValue, type Firestore, type Timestamp } from 'firebase-admin/firestore';
import type {
  MobileRechargeApiPublicMetadata,
  MobileRechargeAuditLogRecord,
  MobileRechargeOfferRecord,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargeOrderStatusEvent,
  MobileRechargeSettingsRecord,
  WalletTransactionRecord,
} from '../types/commerce.ts';
import type {
  RechargeFinalizeTransactionParams,
  RechargeRefundTransactionParams,
  RechargeReserveTransactionParams,
  RechargeWalletBackend,
  RechargeWalletSnapshot,
} from './mobileRechargeEngine.ts';

export function bdtToPoisha(bdt: number): number {
  const n = Number(bdt);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function poishaToBdt(poisha: number): number {
  const n = Number(poisha);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function buildIdempotencyDocId(uid: string, idempotencyKey: string): string {
  return `IDEM-${sha256Hex(`${uid}:${idempotencyKey}`).slice(0, 48)}`;
}

export function buildCallbackReplayDocId(params: {
  orderId: string;
  providerTransactionId: string;
  status: string;
}): string {
  return `CB-${sha256Hex(`${params.orderId}|${params.providerTransactionId}|${params.status.toLowerCase()}`).slice(0, 48)}`;
}

export function computeCanonicalRechargeFingerprint(params: {
  uid: string;
  operatorId: string;
  normalizedMobile: string;
  rechargeType: string;
  amountBdt: number;
}): string {
  const canonical = [
    String(params.uid || '').trim(),
    String(params.operatorId || '').trim().toLowerCase(),
    String(params.normalizedMobile || '').trim(),
    String(params.rechargeType || '').trim().toLowerCase(),
    String(bdtToPoisha(params.amountBdt)),
  ].join('|');
  return sha256Hex(canonical);
}

function toIsoStringSafe(value: unknown): string {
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

function normalizeWalletSnapshot(uid: string, raw: Record<string, any> | undefined, exists: boolean): RechargeWalletSnapshot {
  if (!exists || !raw) {
    return {
      resellerUid: uid,
      ownerUid: uid,
      hasWalletDocument: false,
      availableBalanceBdt: 0,
      pendingProfitBdt: 0,
      settledProfitBdt: 0,
      totalCreditedEarningsBdt: 0,
      reservedWithdrawalBdt: 0,
      totalWithdrawnBdt: 0,
      totalAdjustedBdt: 0,
      totalDepositsBdt: 0,
      currency: 'BDT',
      updatedAt: '',
    };
  }
  return {
    resellerUid: uid,
    ownerUid: String(raw.ownerUid || uid),
    hasWalletDocument: true,
    availableBalanceBdt: poishaToBdt(bdtToPoisha(Number(raw.availableBalanceBdt) || 0)),
    pendingProfitBdt: Math.max(0, poishaToBdt(bdtToPoisha(Number(raw.pendingProfitBdt) || 0))),
    settledProfitBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.settledProfitBdt ?? raw.totalCreditedEarningsBdt) || 0))
    ),
    totalCreditedEarningsBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.totalCreditedEarningsBdt) || 0))
    ),
    reservedWithdrawalBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.reservedWithdrawalBdt) || 0))
    ),
    totalWithdrawnBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.totalWithdrawnBdt) || 0))
    ),
    totalAdjustedBdt: poishaToBdt(bdtToPoisha(Number(raw.totalAdjustedBdt) || 0)),
    outstandingReturnChargesBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.outstandingReturnChargesBdt) || 0))
    ),
    totalReturnChargesBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.totalReturnChargesBdt) || 0))
    ),
    totalDeliveryRefundsBdt: Math.max(
      0,
      poishaToBdt(bdtToPoisha(Number(raw.totalDeliveryRefundsBdt) || 0))
    ),
    totalDepositsBdt: Math.max(0, poishaToBdt(bdtToPoisha(Number(raw.totalDepositsBdt) || 0))),
    currency: 'BDT',
    updatedAt: toIsoStringSafe(raw.updatedAt),
    rawDoc: raw,
  };
}

function normalizeWalletTransactionDoc(raw: Record<string, any>): WalletTransactionRecord {
  return {
    transactionId: String(raw.transactionId || ''),
    resellerUid: String(raw.resellerUid || ''),
    orderId: String(raw.orderId || ''),
    withdrawalRequestId: String(raw.withdrawalRequestId || ''),
    type: raw.type,
    direction: raw.direction === 'debit' ? 'debit' : 'credit',
    amount: poishaToBdt(bdtToPoisha(Number(raw.amount) || 0)),
    balanceAfterBdt: poishaToBdt(bdtToPoisha(Number(raw.balanceAfterBdt) || 0)),
    currency: 'BDT',
    status: raw.status || 'completed',
    description: String(raw.description || ''),
    processedBy: String(raw.processedBy || ''),
    idempotencyKey: String(raw.idempotencyKey || ''),
    ...(raw.commissionSource !== undefined ? { commissionSource: String(raw.commissionSource) } : {}),
    ...(raw.commissionPercentage !== undefined
      ? { commissionPercentage: Number(raw.commissionPercentage) || 0 }
      : {}),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date().toISOString(),
  };
}

function normalizeOrderDoc(raw: Record<string, any>): MobileRechargeOrderRecord {
  return {
    ...(raw as MobileRechargeOrderRecord),
    amountBdt: poishaToBdt(bdtToPoisha(Number(raw.amountBdt) || 0)),
    commissionRatePercentSnapshot: Number(raw.commissionRatePercentSnapshot) || 0,
    commissionAmountBdt: poishaToBdt(bdtToPoisha(Number(raw.commissionAmountBdt) || 0)),
    commissionEligible: Boolean(raw.commissionEligible),
    commissionCredited: Boolean(raw.commissionCredited),
    commissionReversed: Boolean(raw.commissionReversed),
    providerResponseVerified: Boolean(raw.providerResponseVerified),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date().toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date().toISOString(),
  };
}

/**
 * Strictly keep ONLY keys permitted by deployed firestore.rules `isValidMobileRechargeApiConfigDoc()`
 * so writes via RestTokenRechargeBackend never hit PERMISSION_DENIED on client rules.
 */
function sanitizeApiMetadataForFirestore(
  meta: MobileRechargeApiPublicMetadata
): Record<string, any> {
  return {
    docId: meta.docId || 'config',
    providerName: String(meta.providerName || ''),
    baseUrl: String(meta.baseUrl || ''),
    endpointPath: String(meta.endpointPath || ''),
    apiVersion: String(meta.apiVersion || 'v1'),
    mode: meta.mode === 'live' ? 'live' : 'sandbox',
    enabled: Boolean(meta.enabled),
    connectionStatus: meta.connectionStatus || 'not_configured',
    lastConnectionTestAt: String(meta.lastConnectionTestAt || ''),
    lastConnectionTestOk: Boolean(meta.lastConnectionTestOk),
    lastConnectionTestMessage: String(meta.lastConnectionTestMessage || '').slice(0, 500),
    hasApiKey: Boolean(meta.hasApiKey),
    hasApiSecret: Boolean(meta.hasApiSecret),
    hasUsername: Boolean(meta.hasUsername),
    maskedApiKey: String(meta.maskedApiKey || ''),
    maskedApiSecret: String(meta.maskedApiSecret || ''),
    maskedUsername: String(meta.maskedUsername || ''),
    operatorMappings: meta.operatorMappings || {},
    updatedByEmail: String(meta.updatedByEmail || ''),
    updatedAt: String(meta.updatedAt || new Date().toISOString()),
  };
}

export class FirestoreAdminRechargeBackend implements RechargeWalletBackend {
  public readonly isAuthoritativeFirestore = true;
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

  public async getWallet(uid: string): Promise<RechargeWalletSnapshot> {
    const snap = await this.db.collection('resellerWallets').doc(uid).get();
    return normalizeWalletSnapshot(uid, snap.data() as Record<string, any> | undefined, snap.exists);
  }

  public async reserveForOrder(params: RechargeReserveTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    deduplicated?: boolean;
    existingOrder?: MobileRechargeOrderRecord;
    existingHoldTxn?: WalletTransactionRecord | null;
    balanceBeforeBdt?: number;
    balanceAfterBdt?: number;
  }> {
    const { uid, order, holdTxn, requestFingerprint, isAutomaticMode } = params;
    const amountPoisha = bdtToPoisha(order.amountBdt);
    const idemDocId = buildIdempotencyDocId(uid, order.idempotencyKey);

    const idemRef = this.db.collection('mobileRechargeIdempotency').doc(idemDocId);
    const walletRef = this.db.collection('resellerWallets').doc(uid);
    const orderRef = this.db.collection('mobileRechargeOrders').doc(order.orderId);
    const holdTxnRef = this.db.collection('walletTransactions').doc(holdTxn.transactionId);

    const txResult = await this.db.runTransaction(async (tx) => {
      // ALL READS MUST PRECEDE WRITES IN FIRESTORE TRANSACTIONS
      const existingIdemSnap = await tx.get(idemRef);
      if (existingIdemSnap.exists) {
        const idemData = (existingIdemSnap.data() || {}) as Record<string, any>;
        const storedFingerprint = String(idemData.requestFingerprint || '');
        const storedOrderId = String(idemData.orderId || '');
        if (storedFingerprint && storedFingerprint !== requestFingerprint) {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            messageBn:
              'একই Idempotency Key ব্যবহার করে ভিন্ন রিচার্জ তথ্য পাঠানো হয়েছে (Conflict)। অনুগ্রহ করে নতুন করে চেষ্টা করুন।',
          };
        }
        if (storedOrderId) {
          const existingOrderRef = this.db.collection('mobileRechargeOrders').doc(storedOrderId);
          const existingHoldRef = this.db.collection('walletTransactions').doc(`RCH-HOLD-${storedOrderId}`);
          const [existingOrderSnap, existingHoldSnap] = await Promise.all([
            tx.get(existingOrderRef),
            tx.get(existingHoldRef),
          ]);
          if (existingOrderSnap.exists) {
            const normalizedExisting = normalizeOrderDoc(existingOrderSnap.data() as Record<string, any>);
            return {
              ok: true,
              statusCode: 200,
              deduplicated: true,
              existingOrder: normalizedExisting,
              existingHoldTxn: existingHoldSnap.exists
                ? normalizeWalletTransactionDoc(existingHoldSnap.data() as Record<string, any>)
                : null,
              balanceBeforeBdt: normalizedExisting.walletBalanceBeforeBdt,
              balanceAfterBdt: normalizedExisting.walletBalanceAfterHoldBdt,
              messageBn: 'এই রিচার্জ অনুরোধটি ইতিমধ্যে গৃহীত হয়েছে (Idempotent Replay)।',
            };
          }
        }
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'IDEMPOTENCY_CONFLICT',
          messageBn: 'একই Idempotency Key-এর অনুরোধ প্রক্রিয়াধীন বা অসম্পূর্ণ রয়েছে।',
        };
      }

      const [walletSnap, existingOrderSnap, existingHoldSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(orderRef),
        tx.get(holdTxnRef),
      ]);

      if (!walletSnap.exists) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INSUFFICIENT_WALLET_BALANCE',
          balanceBeforeBdt: 0,
          messageBn:
            'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।',
        };
      }

      const walletData = (walletSnap.data() || {}) as Record<string, any>;
      const balanceBeforePoisha = bdtToPoisha(Number(walletData.availableBalanceBdt) || 0);
      const prevAdjustedPoisha = bdtToPoisha(Number(walletData.totalAdjustedBdt) || 0);

      if (balanceBeforePoisha < amountPoisha) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INSUFFICIENT_WALLET_BALANCE',
          balanceBeforeBdt: poishaToBdt(balanceBeforePoisha),
          messageBn:
            'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।',
        };
      }

      if (existingOrderSnap.exists || existingHoldSnap.exists) {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'ORDER_ID_COLLISION',
          balanceBeforeBdt: poishaToBdt(balanceBeforePoisha),
          messageBn: 'অর্ডার আইডি কনফ্লিক্ট ঘটেছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
        };
      }

      const balanceAfterPoisha = balanceBeforePoisha - amountPoisha;
      const nextAdjustedPoisha = prevAdjustedPoisha - amountPoisha;
      const balanceBeforeBdt = poishaToBdt(balanceBeforePoisha);
      const balanceAfterBdt = poishaToBdt(balanceAfterPoisha);
      const nextAdjustedBdt = poishaToBdt(nextAdjustedPoisha);

      const nowMs = Date.now();
      const createdAtIso = order.createdAt || new Date(nowMs).toISOString();
      const expiresAtIso = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();

      const persistedOrder: MobileRechargeOrderRecord = {
        ...order,
        status: isAutomaticMode ? 'processing' : 'pending',
        walletBalanceBeforeBdt: balanceBeforeBdt,
        walletBalanceAfterHoldBdt: balanceAfterBdt,
        walletPaymentStatus: 'reserved',
        walletSyncStatus: 'synced',
        commissionCredited: false,
        commissionWalletTxnId: '',
        commissionReversed: false,
        commissionReversalTxnId: '',
        providerResponseVerified: false,
        completedByAdminUid: '',
        completedByAdminEmail: '',
        completedAt: '',
        adminNote: '',
      };

      const persistedHoldTxn: Record<string, any> = {
        transactionId: holdTxn.transactionId,
        resellerUid: uid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'mobile_recharge_payment_reserve',
        direction: 'debit',
        amount: poishaToBdt(amountPoisha),
        balanceAfterBdt,
        currency: 'BDT',
        status: 'reserved',
        description: holdTxn.description,
        processedBy: uid,
        idempotencyKey: holdTxn.idempotencyKey,
        commissionSource: holdTxn.commissionSource || `Mobile Recharge (${order.operatorNameEn})`,
        commissionPercentage: order.commissionRatePercentSnapshot,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      // WRITES: atomic update + hold ledger + order + idempotency guard
      tx.update(walletRef, {
        availableBalanceBdt: balanceAfterBdt,
        totalAdjustedBdt: nextAdjustedBdt,
        lastMobileRechargeOrderId: order.orderId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.set(holdTxnRef, persistedHoldTxn);
      tx.set(
        orderRef,
        Object.fromEntries(Object.entries(persistedOrder).filter(([, v]) => v !== undefined))
      );
      tx.set(idemRef, {
        idempotencyDocId: idemDocId,
        idempotencyKey: order.idempotencyKey,
        ownerUid: uid,
        orderId: order.orderId,
        requestFingerprint,
        operatorId: order.operatorId,
        amountPoisha,
        status: 'reserved',
        createdAt: createdAtIso,
        expiresAt: expiresAtIso,
        retentionDays: 30,
      });

      return {
        ok: true,
        statusCode: 201,
        deduplicated: false,
        balanceBeforeBdt,
        balanceAfterBdt,
      };
    });

    return txResult;
  }

  public async updateAutomaticDispatchOutcome(params: {
    orderId: string;
    status: MobileRechargeOrderStatus;
    providerTransactionId: string;
    providerResponseStatus: string;
    providerResponseMessage: string;
    providerResponseVerified: boolean;
    statusEvent: MobileRechargeOrderStatusEvent;
    updatedAt: string;
  }): Promise<{ ok: boolean; order?: MobileRechargeOrderRecord }> {
    const orderRef = this.db.collection('mobileRechargeOrders').doc(params.orderId);
    const updatedOrder = await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) {
        throw new Error(`Order ${params.orderId} not found in Firestore`);
      }
      const current = normalizeOrderDoc(snap.data() as Record<string, any>);
      const next: MobileRechargeOrderRecord = {
        ...current,
        status: params.status,
        providerTransactionId: params.providerTransactionId || current.providerTransactionId,
        providerResponseStatus: params.providerResponseStatus,
        providerResponseMessage: params.providerResponseMessage,
        providerResponseVerified: params.providerResponseVerified,
        updatedAt: params.updatedAt,
        statusHistory: [...(current.statusHistory || []), params.statusEvent].slice(-40),
      };
      tx.set(orderRef, next);
      return next;
    });
    return { ok: true, order: updatedOrder };
  }

  public async finalizeAndCreditCommission(params: RechargeFinalizeTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    finalizeTxn?: WalletTransactionRecord | null;
    commissionTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }> {
    const orderRef = this.db.collection('mobileRechargeOrders').doc(params.orderId);
    const finalizeTxnId = `RCH-FIN-${params.orderId}`;
    const finRef = this.db.collection('walletTransactions').doc(finalizeTxnId);
    const commTxnId = `WTX-RCH-${params.orderId}`;
    const commRef = this.db.collection('walletTransactions').doc(commTxnId);
    const replayRef = params.callbackReplayKey
      ? this.db
          .collection('mobileRechargeCallbackEvents')
          .doc(
            buildCallbackReplayDocId({
              orderId: params.orderId,
              providerTransactionId: params.providerTransactionId || '',
              status: params.targetStatus,
            })
          )
      : null;

    return this.db.runTransaction(async (tx) => {
      // 1. ALL READS FIRST
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) {
        return {
          ok: false,
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
        };
      }
      const order = normalizeOrderDoc(orderSnap.data() as Record<string, any>);

      let replaySnap: FirebaseFirestore.DocumentSnapshot | null = null;
      if (replayRef) {
        replaySnap = await tx.get(replayRef);
      }

      if (replaySnap?.exists) {
        return {
          ok: true,
          statusCode: 200,
          duplicateIgnored: true,
          order,
          finalizeTxn: null,
          commissionTxn: null,
          messageBn: 'ডুপ্লিকেট কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
        };
      }

      const mode = order.fulfillmentMode || 'manual';
      const isAlreadyCompleted = order.status === 'completed' || order.status === 'successful';

      if (
        order.status === 'failed' ||
        order.status === 'cancelled' ||
        order.status === 'refunded'
      ) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'INVALID_STATUS_TRANSITION',
          messageBn: `${order.status} অবস্থায় থাকা অর্ডার Completed করা যাবে না।`,
        };
      }

      const effectiveVerified =
        order.providerResponseVerified || Boolean(params.providerResponseVerified);
      const effectiveProviderTxnId =
        String(params.providerTransactionId || '').trim() || order.providerTransactionId;
      const isAuthorizedManualFallback =
        mode === 'automatic' &&
        Boolean(params.allowManualFallback) &&
        params.actorRole === 'admin' &&
        Boolean(String(params.adminNote || '').trim()) &&
        (order.status === 'pending' || order.status === 'processing');

      if (mode === 'automatic' && !isAuthorizedManualFallback && (!effectiveVerified || !effectiveProviderTxnId)) {
        return {
          ok: false,
          statusCode: 403,
          errorCode: 'UNVERIFIED_PROVIDER_CONFIRMATION',
          messageBn:
            'নিরাপত্তা নীতি: Automatic API মোডের অর্ডারে যাচাইকৃত Provider API রেসপন্স ও Provider Txn ID ছাড়া Successful/Completed করা যাবে না।',
        };
      }

      const walletRef = this.db.collection('resellerWallets').doc(order.ownerUid);
      const holdTxnId = order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`;
      const holdRef = this.db.collection('walletTransactions').doc(holdTxnId);

      const [walletSnap, holdSnap, finSnap, commSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(holdRef),
        tx.get(finRef),
        tx.get(commRef),
      ]);

      if (!walletSnap.exists) {
        return {
          ok: false,
          statusCode: 500,
          errorCode: 'WALLET_NOT_FOUND',
          messageBn: 'রিসেলারের Main Reseller Wallet খুঁজে পাওয়া যায়নি।',
        };
      }

      if (
        (isAlreadyCompleted || order.commissionCredited) &&
        finSnap.exists &&
        (!order.commissionEligible || commSnap.exists || bdtToPoisha(order.commissionAmountBdt) <= 0)
      ) {
        if (params.isCallback) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: true,
            order,
            finalizeTxn: null,
            commissionTxn: null,
            messageBn: 'ডুপ্লিকেট সফল কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
          };
        }
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'ALREADY_COMPLETED',
          messageBn:
            'এই রিচার্জ অর্ডারটি ইতিমধ্যে Completed হিসেবে সম্পন্ন হয়েছে এবং কমিশন একবার ক্রেডিট হয়েছে (ডুপ্লিকেট ক্রেডিট অনুমোদিত নয়)।',
        };
      }

      // Compute exact poisha balances
      const wData = (walletSnap.data() || {}) as Record<string, any>;
      const prevBalPoisha = bdtToPoisha(Number(wData.availableBalanceBdt) || 0);
      const prevCreditedPoisha = bdtToPoisha(Number(wData.totalCreditedEarningsBdt) || 0);
      const prevSettledPoisha = bdtToPoisha(
        Number(wData.settledProfitBdt ?? wData.totalCreditedEarningsBdt) || 0
      );

      const rateBasisPoints = Math.round(
        Math.max(0, Math.min(25, Number(order.commissionRatePercentSnapshot) || 0)) * 100
      );
      const orderAmountPoisha = bdtToPoisha(order.amountBdt);
      const computedCommPoisha = order.commissionEligible
        ? Math.round((orderAmountPoisha * rateBasisPoints) / 10000)
        : 0;
      const commPoisha =
        computedCommPoisha > 0 ? computedCommPoisha : bdtToPoisha(order.commissionAmountBdt);

      const shouldCreditCommission =
        order.commissionEligible &&
        commPoisha > 0 &&
        !order.commissionCredited &&
        !commSnap.exists;

      const nextBalPoisha = prevBalPoisha + (shouldCreditCommission ? commPoisha : 0);
      const nextCreditedPoisha = prevCreditedPoisha + (shouldCreditCommission ? commPoisha : 0);
      const nextSettledPoisha = prevSettledPoisha + (shouldCreditCommission ? commPoisha : 0);

      const prevBalBdt = poishaToBdt(prevBalPoisha);
      const nextBalBdt = poishaToBdt(nextBalPoisha);
      const nextCreditedBdt = poishaToBdt(nextCreditedPoisha);
      const nextSettledBdt = poishaToBdt(nextSettledPoisha);
      const commBdt = poishaToBdt(commPoisha);

      const ts = params.statusEvent.createdAt || new Date().toISOString();
      const effectiveStatus: MobileRechargeOrderStatus =
        mode === 'manual' || isAuthorizedManualFallback
          ? 'completed'
          : params.targetStatus === 'completed'
            ? 'completed'
            : 'successful';

      // 2. WRITES ONLY
      if (holdSnap.exists && String(holdSnap.data()?.status || '') !== 'completed') {
        tx.update(holdRef, {
          status: 'completed',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let createdFinalizeTxn: WalletTransactionRecord | null = null;
      if (!finSnap.exists) {
        createdFinalizeTxn = {
          transactionId: finalizeTxnId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'mobile_recharge_payment_finalize',
          direction: 'debit',
          amount: poishaToBdt(orderAmountPoisha),
          balanceAfterBdt: prevBalBdt,
          currency: 'BDT',
          status: 'completed',
          description: params.finalizeTxnDescription,
          processedBy:
            mode === 'manual'
              ? `manual_recharge_admin_${params.actorUid || 'admin'}`
              : isAuthorizedManualFallback
                ? `manual_fallback_admin_${params.actorUid || 'admin'}`
                : 'mobile_recharge_provider_verified',
          idempotencyKey: `idem_rch_fin_${order.orderId}`,
          commissionSource: `Mobile Recharge (${order.operatorNameEn})`,
          commissionPercentage: order.commissionRatePercentSnapshot,
          createdAt: ts,
          updatedAt: ts,
        };
        tx.set(finRef, {
          ...createdFinalizeTxn,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let createdCommTxn: WalletTransactionRecord | null = null;
      if (shouldCreditCommission) {
        tx.update(walletRef, {
          availableBalanceBdt: nextBalBdt,
          totalCreditedEarningsBdt: nextCreditedBdt,
          settledProfitBdt: nextSettledBdt,
          updatedAt: FieldValue.serverTimestamp(),
        });

        createdCommTxn = {
          transactionId: commTxnId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'mobile_recharge_commission_credit',
          direction: 'credit',
          amount: commBdt,
          balanceAfterBdt: nextBalBdt,
          currency: 'BDT',
          status: 'completed',
          description: params.commissionTxnDescription,
          processedBy: 'mobile_recharge_commission',
          idempotencyKey: `idem_rch_comm_${order.orderId}`,
          commissionSource: `Mobile Recharge (${order.operatorNameEn})`,
          commissionPercentage: order.commissionRatePercentSnapshot,
          createdAt: ts,
          updatedAt: ts,
        };
        tx.set(commRef, {
          ...createdCommTxn,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const nextOrder: MobileRechargeOrderRecord = {
        ...order,
        status: effectiveStatus,
        providerTransactionId: effectiveProviderTxnId,
        providerResponseStatus:
          params.providerResponseStatus || order.providerResponseStatus || effectiveStatus.toUpperCase(),
        providerResponseMessage:
          params.providerResponseMessage || order.providerResponseMessage,
        providerResponseVerified: effectiveVerified,
        adminNote:
          params.adminNote !== undefined ? params.adminNote : order.adminNote,
        ...(params.actorRole === 'admin'
          ? {
              completedByAdminUid: params.actorUid || '',
              completedByAdminEmail: params.actorEmail || '',
              completedAt: ts,
            }
          : {}),
        walletPaymentStatus: 'finalized',
        walletFinalizeTxnId: finalizeTxnId,
        walletSyncStatus: 'synced',
        ...(shouldCreditCommission || order.commissionCredited
          ? {
              commissionCredited: true,
              commissionStatus: 'credited' as const,
              commissionWalletTxnId: order.commissionWalletTxnId || commTxnId,
              commissionCreditedAt: order.commissionCreditedAt || ts,
            }
          : {}),
        updatedAt: ts,
        statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
      };

      tx.set(orderRef, nextOrder);

      if (replayRef) {
        tx.set(replayRef, {
          replayDocId: replayRef.id,
          orderId: order.orderId,
          providerTransactionId: effectiveProviderTxnId,
          status: effectiveStatus,
          amountPoisha: orderAmountPoisha,
          processedAt: ts,
        });
      }

      return {
        ok: true,
        statusCode: 200,
        order: nextOrder,
        finalizeTxn:
          createdFinalizeTxn ||
          (finSnap.exists ? normalizeWalletTransactionDoc(finSnap.data() as Record<string, any>) : null),
        commissionTxn:
          createdCommTxn ||
          (commSnap.exists ? normalizeWalletTransactionDoc(commSnap.data() as Record<string, any>) : null),
        walletBalanceAfterBdt: nextBalBdt,
      };
    });
  }

  public async refundHeldOrder(params: RechargeRefundTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    refundTxn?: WalletTransactionRecord | null;
    commissionReversalTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }> {
    const orderRef = this.db.collection('mobileRechargeOrders').doc(params.orderId);
    const refundTxnId = `RCH-REF-${params.orderId}`;
    const refundRef = this.db.collection('walletTransactions').doc(refundTxnId);
    const commTxnId = `WTX-RCH-${params.orderId}`;
    const commRef = this.db.collection('walletTransactions').doc(commTxnId);
    const revTxnId = `WTX-RCHREV-${params.orderId}`;
    const revRef = this.db.collection('walletTransactions').doc(revTxnId);
    const replayRef = params.callbackReplayKey
      ? this.db
          .collection('mobileRechargeCallbackEvents')
          .doc(
            buildCallbackReplayDocId({
              orderId: params.orderId,
              providerTransactionId: params.providerTransactionId || '',
              status: params.targetStatus,
            })
          )
      : null;

    return this.db.runTransaction(async (tx) => {
      // 1. ALL READS FIRST
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) {
        return {
          ok: false,
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
        };
      }
      const order = normalizeOrderDoc(orderSnap.data() as Record<string, any>);

      let replaySnap: FirebaseFirestore.DocumentSnapshot | null = null;
      if (replayRef) {
        replaySnap = await tx.get(replayRef);
      }

      if (replaySnap?.exists) {
        return {
          ok: true,
          statusCode: 200,
          duplicateIgnored: true,
          order,
          refundTxn: null,
          commissionReversalTxn: null,
          messageBn: 'ডুপ্লিকেট রিফান্ড কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
        };
      }

      const isAlreadyCompleted = order.status === 'completed' || order.status === 'successful';
      if (
        (params.targetStatus === 'failed' || params.targetStatus === 'cancelled') &&
        (isAlreadyCompleted || order.commissionCredited)
      ) {
        return {
          ok: false,
          statusCode: 400,
          errorCode: 'CANNOT_FAIL_COMPLETED_ORDER',
          messageBn:
            'ইতিমধ্যে Completed ও কমিশন ক্রেডিট হওয়া অর্ডার Failed/Cancelled করা যাবে না। প্রয়োজনে Refunded ব্যবহার করুন।',
        };
      }

      const walletRef = this.db.collection('resellerWallets').doc(order.ownerUid);
      const holdTxnId = order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`;
      const holdRef = this.db.collection('walletTransactions').doc(holdTxnId);

      const [walletSnap, holdSnap, refundSnap, commSnap, revSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(holdRef),
        tx.get(refundRef),
        tx.get(commRef),
        tx.get(revRef),
      ]);

      if (!walletSnap.exists) {
        return {
          ok: false,
          statusCode: 500,
          errorCode: 'WALLET_NOT_FOUND',
          messageBn: 'রিসেলারের Main Reseller Wallet খুঁজে পাওয়া যায়নি।',
        };
      }

      // Independent idempotency checks for principal refund & commission reversal
      const principalWasHeld =
        holdSnap.exists ||
        order.walletPaymentStatus === 'reserved' ||
        order.walletPaymentStatus === 'finalized' ||
        order.walletPaymentStatus === 'refunded';
      const needPrincipalRefund =
        principalWasHeld &&
        !refundSnap.exists &&
        order.walletPaymentStatus !== 'not_applicable' &&
        order.walletPaymentStatus !== 'refunded';

      const commWasCredited = Boolean(order.commissionCredited || commSnap.exists);
      const creditedCommPoisha = commSnap.exists
        ? bdtToPoisha(Number(commSnap.data()?.amount) || 0)
        : bdtToPoisha(order.commissionAmountBdt);
      const needCommissionReversal =
        commWasCredited &&
        creditedCommPoisha > 0 &&
        !order.commissionReversed &&
        !revSnap.exists;

      // Reject duplicate admin mark-failed/cancelled on already refunded order
      if (
        !needPrincipalRefund &&
        !needCommissionReversal &&
        (params.targetStatus === 'failed' || params.targetStatus === 'cancelled') &&
        (order.status === 'failed' || order.status === 'cancelled' || order.walletPaymentStatus === 'refunded')
      ) {
        if (params.isCallback) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: true,
            order,
            refundTxn: null,
            commissionReversalTxn: null,
          };
        }
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'ALREADY_FAILED_OR_REFUNDED',
          messageBn: 'এই অর্ডারটি ইতিমধ্যে Failed/Cancelled ও রিফান্ড সম্পন্ন হয়েছে (ডুপ্লিকেট রিফান্ড অনুমোদিত নয়)।',
        };
      }

      // If targetStatus === 'refunded' and both principal refund and commission reversal already settled: return idempotently
      if (!needPrincipalRefund && !needCommissionReversal && order.status === params.targetStatus) {
        const wData = (walletSnap.data() || {}) as Record<string, any>;
        return {
          ok: true,
          statusCode: 200,
          duplicateIgnored: Boolean(params.isCallback),
          order,
          refundTxn: null,
          commissionReversalTxn: null,
          walletBalanceAfterBdt: poishaToBdt(bdtToPoisha(Number(wData.availableBalanceBdt) || 0)),
        };
      }

      const wData = (walletSnap.data() || {}) as Record<string, any>;
      const prevBalPoisha = bdtToPoisha(Number(wData.availableBalanceBdt) || 0);
      const prevAdjPoisha = bdtToPoisha(Number(wData.totalAdjustedBdt) || 0);
      const prevCreditedPoisha = bdtToPoisha(Number(wData.totalCreditedEarningsBdt) || 0);
      const prevSettledPoisha = bdtToPoisha(
        Number(wData.settledProfitBdt ?? wData.totalCreditedEarningsBdt) || 0
      );

      const refundPoisha = needPrincipalRefund ? bdtToPoisha(order.amountBdt) : 0;
      const reversalPoisha = needCommissionReversal ? creditedCommPoisha : 0;

      // Preserve exact balance sheet identity: available = totalCredited + totalAdjusted - withdrawn - reserved
      const creditedReductionPoisha = Math.min(prevCreditedPoisha, reversalPoisha);
      const overflowReversalPoisha = reversalPoisha - creditedReductionPoisha;

      const nextBalPoisha = prevBalPoisha + refundPoisha - reversalPoisha;
      const nextAdjPoisha = prevAdjPoisha + refundPoisha - overflowReversalPoisha;
      const nextCreditedPoisha = prevCreditedPoisha - creditedReductionPoisha;
      const nextSettledPoisha = Math.max(0, prevSettledPoisha - creditedReductionPoisha);

      const nextBalBdt = poishaToBdt(nextBalPoisha);
      const nextAdjBdt = poishaToBdt(nextAdjPoisha);
      const nextCreditedBdt = poishaToBdt(nextCreditedPoisha);
      const nextSettledBdt = poishaToBdt(nextSettledPoisha);

      const ts = params.statusEvent.createdAt || new Date().toISOString();

      // 2. WRITES ONLY
      if (refundPoisha > 0 || reversalPoisha > 0) {
        tx.update(walletRef, {
          availableBalanceBdt: nextBalBdt,
          totalAdjustedBdt: nextAdjBdt,
          totalCreditedEarningsBdt: nextCreditedBdt,
          settledProfitBdt: nextSettledBdt,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (holdSnap.exists && String(holdSnap.data()?.status || '') !== 'reversed') {
        tx.update(holdRef, {
          status: 'reversed',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let createdRefundTxn: WalletTransactionRecord | null = null;
      if (needPrincipalRefund) {
        createdRefundTxn = {
          transactionId: refundTxnId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'mobile_recharge_refund',
          direction: 'credit',
          amount: poishaToBdt(refundPoisha),
          balanceAfterBdt: nextBalBdt,
          currency: 'BDT',
          status: 'completed',
          description: `মোবাইল রিচার্জ রিফান্ড (${order.operatorNameEn} ${order.maskedMobileNumber} · অর্ডার #${order.orderId}) — ${params.reason}`.slice(0, 390),
          processedBy: 'mobile_recharge_refund',
          idempotencyKey: `idem_rch_ref_${order.orderId}`,
          commissionSource: `Mobile Recharge Refund (${order.operatorNameEn})`,
          commissionPercentage: 0,
          createdAt: ts,
          updatedAt: ts,
        };
        tx.set(refundRef, {
          ...createdRefundTxn,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let createdRevTxn: WalletTransactionRecord | null = null;
      if (needCommissionReversal) {
        createdRevTxn = {
          transactionId: revTxnId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'mobile_recharge_commission_reversal',
          direction: 'debit',
          amount: poishaToBdt(reversalPoisha),
          balanceAfterBdt: nextBalBdt,
          currency: 'BDT',
          status: 'completed',
          description: `রিচার্জ রিফান্ড কমিশন রিভার্সাল (${order.orderId}) — ${params.reason}`.slice(0, 390),
          processedBy: 'mobile_recharge_refund_reversal',
          idempotencyKey: `idem_rch_rev_${order.orderId}`,
          commissionSource: `Mobile Recharge Reversal (${order.operatorNameEn})`,
          commissionPercentage: order.commissionRatePercentSnapshot,
          createdAt: ts,
          updatedAt: ts,
        };
        tx.set(revRef, {
          ...createdRevTxn,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const nextOrder: MobileRechargeOrderRecord = {
        ...order,
        status: params.targetStatus,
        providerTransactionId:
          String(params.providerTransactionId || '').trim() || order.providerTransactionId,
        providerResponseStatus:
          params.providerResponseStatus || order.providerResponseStatus,
        providerResponseMessage:
          params.providerResponseMessage || order.providerResponseMessage,
        providerResponseVerified:
          order.providerResponseVerified || Boolean(params.providerResponseVerified),
        adminNote:
          params.adminNote !== undefined ? params.adminNote : order.adminNote,
        failureOrCancelReason: params.reason,
        walletPaymentStatus: 'refunded',
        walletRefundTxnId: refundTxnId,
        walletSyncStatus: 'synced',
        ...(commWasCredited
          ? {
              commissionReversed: true,
              commissionStatus: 'reversed' as const,
              commissionReversalTxnId: order.commissionReversalTxnId || revTxnId,
              commissionReversedAt: order.commissionReversedAt || ts,
            }
          : {}),
        updatedAt: ts,
        statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
      };

      tx.set(orderRef, nextOrder);

      if (replayRef) {
        tx.set(replayRef, {
          replayDocId: replayRef.id,
          orderId: order.orderId,
          providerTransactionId: nextOrder.providerTransactionId,
          status: params.targetStatus,
          amountPoisha: bdtToPoisha(order.amountBdt),
          processedAt: ts,
        });
      }

      return {
        ok: true,
        statusCode: 200,
        order: nextOrder,
        refundTxn: createdRefundTxn,
        commissionReversalTxn: createdRevTxn,
        walletBalanceAfterBdt: nextBalBdt,
      };
    });
  }

  public async setProcessingStatus(params: {
    orderId: string;
    nextStatus: MobileRechargeOrderStatus;
    providerTransactionId?: string;
    providerResponseStatus?: string;
    adminNote?: string;
    statusEvent: MobileRechargeOrderStatusEvent;
  }): Promise<{ ok: boolean; statusCode: number; errorCode?: string; messageBn?: string; order?: MobileRechargeOrderRecord }> {
    const orderRef = this.db.collection('mobileRechargeOrders').doc(params.orderId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists) {
        return {
          ok: false,
          statusCode: 404,
          errorCode: 'ORDER_NOT_FOUND',
          messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
        };
      }
      const order = normalizeOrderDoc(snap.data() as Record<string, any>);
      if (
        order.status === 'completed' ||
        order.status === 'successful' ||
        order.status === 'failed' ||
        order.status === 'cancelled' ||
        order.status === 'refunded'
      ) {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'INVALID_STATUS_TRANSITION',
          messageBn: `${order.status} অবস্থায় থাকা অর্ডার পুনরায় ${params.nextStatus} করা যাবে না।`,
        };
      }
      const next: MobileRechargeOrderRecord = {
        ...order,
        status: params.nextStatus,
        providerTransactionId:
          String(params.providerTransactionId || '').trim() || order.providerTransactionId,
        providerResponseStatus:
          params.providerResponseStatus || order.providerResponseStatus,
        adminNote:
          params.adminNote !== undefined ? params.adminNote : order.adminNote,
        updatedAt: params.statusEvent.createdAt,
        statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
      };
      tx.set(orderRef, next);
      return { ok: true, statusCode: 200, order: next };
    });
  }

  public async getOrderById(orderId: string): Promise<MobileRechargeOrderRecord | null> {
    const snap = await this.db.collection('mobileRechargeOrders').doc(orderId).get();
    if (!snap.exists) return null;
    return normalizeOrderDoc(snap.data() as Record<string, any>);
  }

  public async listOrdersForReseller(uid: string): Promise<{
    orders: MobileRechargeOrderRecord[];
    walletTransactions: WalletTransactionRecord[];
  }> {
    const [ordersSnap, txnsSnap] = await Promise.all([
      this.db.collection('mobileRechargeOrders').where('ownerUid', '==', uid).get(),
      this.db.collection('walletTransactions').where('resellerUid', '==', uid).get(),
    ]);

    const orders = ordersSnap.docs
      .map((d) => normalizeOrderDoc(d.data() as Record<string, any>))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const walletTransactions = txnsSnap.docs
      .map((d) => normalizeWalletTransactionDoc(d.data() as Record<string, any>))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return { orders, walletTransactions };
  }

  public async listAllOrdersForAdmin(limitCount = 300): Promise<MobileRechargeOrderRecord[]> {
    const snap = await this.db.collection('mobileRechargeOrders').get();
    return snap.docs
      .map((d) => normalizeOrderDoc(d.data() as Record<string, any>))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limitCount);
  }

  public async getSettings(): Promise<MobileRechargeSettingsRecord | null> {
    const snap = await this.db.collection('mobileRechargeSettings').doc('config').get();
    return snap.exists ? (snap.data() as MobileRechargeSettingsRecord) : null;
  }

  public async saveSettings(settings: MobileRechargeSettingsRecord): Promise<void> {
    await this.db.collection('mobileRechargeSettings').doc('config').set(settings);
  }

  public async getApiMetadata(): Promise<MobileRechargeApiPublicMetadata | null> {
    const snap = await this.db.collection('mobileRechargeApiConfig').doc('config').get();
    return snap.exists ? (snap.data() as MobileRechargeApiPublicMetadata) : null;
  }

  public async saveApiMetadata(meta: MobileRechargeApiPublicMetadata): Promise<void> {
    await this.db
      .collection('mobileRechargeApiConfig')
      .doc('config')
      .set(sanitizeApiMetadataForFirestore(meta));
  }

  public async listOffers(): Promise<MobileRechargeOfferRecord[]> {
    const snap = await this.db.collection('mobileRechargeOffers').get();
    return snap.docs
      .map((d) => d.data() as MobileRechargeOfferRecord)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  public async saveOffer(offer: MobileRechargeOfferRecord): Promise<void> {
    await this.db.collection('mobileRechargeOffers').doc(offer.offerId).set(offer);
  }

  public async deleteOffer(offerId: string): Promise<void> {
    await this.db.collection('mobileRechargeOffers').doc(offerId).delete();
  }

  public async listAuditLogs(limitCount = 100): Promise<MobileRechargeAuditLogRecord[]> {
    const snap = await this.db.collection('mobileRechargeAuditLogs').get();
    return snap.docs
      .map((d) => d.data() as MobileRechargeAuditLogRecord)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limitCount);
  }

  public async appendAuditLog(
    log: MobileRechargeAuditLogRecord,
    adminAuditLog?: Record<string, unknown>
  ): Promise<void> {
    const batch = this.db.batch();
    batch.set(this.db.collection('mobileRechargeAuditLogs').doc(log.logId), log);
    if (adminAuditLog) {
      batch.set(this.db.collection('adminAuditLogs').doc(log.logId), {
        ...adminAuditLog,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export function createFirestoreAdminRechargeBackend(db: Firestore): FirestoreAdminRechargeBackend {
  return new FirestoreAdminRechargeBackend(db);
}

export interface RestTokenRechargeBackendOptions {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  idToken?: string;
  idempotencyStore?: Map<string, { orderId: string; fingerprint: string }>;
  callbackReplayStore?: Set<string>;
}

function encodeRestField(val: unknown): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeRestField(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeRestField(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeRestField(val: any): any {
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

function decodeRestDocument(doc: { name?: string; fields?: Record<string, any>; updateTime?: string }): Record<string, any> {
  const parsed: Record<string, any> = {};
  for (const [k, v] of Object.entries(doc?.fields || {})) {
    parsed[k] = decodeRestField(v);
  }
  return parsed;
}

function extractRestErrorMessage(errText: string, status: number): { errorCode: string; message: string } {
  try {
    const parsed = JSON.parse(errText) as { error?: { status?: string; message?: string } };
    const code = String(parsed?.error?.status || `HTTP_${status}`);
    const message = String(parsed?.error?.message || `Firestore REST HTTP ${status}`);
    return { errorCode: code, message };
  } catch {
    return { errorCode: `HTTP_${status}`, message: errText.slice(0, 200) || `Firestore REST HTTP ${status}` };
  }
}

export class RestTokenRechargeBackend implements RechargeWalletBackend {
  public readonly isAuthoritativeFirestore = true;
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly apiKey: string;
  private readonly idToken: string;
  private readonly idempotencyStore: Map<string, { orderId: string; fingerprint: string }>;
  private readonly callbackReplayStore: Set<string>;

  constructor(options: RestTokenRechargeBackendOptions) {
    this.projectId = options.projectId;
    this.databaseId = options.databaseId || '(default)';
    this.apiKey = String(options.apiKey || '').trim();
    this.idToken = String(options.idToken || '').trim();
    this.idempotencyStore = options.idempotencyStore ?? new Map();
    this.callbackReplayStore = options.callbackReplayStore ?? new Set();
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
  ): Promise<{ exists: boolean; data?: Record<string, any>; updateTime?: string }> {
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`
    );
    const res = await fetch(url, {
      method: 'GET',
      headers: this.buildAuthHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) {
      return { exists: false };
    }
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const parsed = JSON.parse(rawText) as { name?: string; fields?: Record<string, any>; updateTime?: string };
    return {
      exists: true,
      data: decodeRestDocument(parsed),
      updateTime: parsed.updateTime,
    };
  }

  private async listCollection(collectionName: string): Promise<Array<Record<string, any>>> {
    const out: Array<Record<string, any>> = [];
    let pageToken = '';
    for (let page = 0; page < 5; page++) {
      const qs = pageToken
        ? `pageSize=300&pageToken=${encodeURIComponent(pageToken)}`
        : 'pageSize=300';
      const url = this.appendKeyIfPublic(
        `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents/${encodeURIComponent(collectionName)}?${qs}`
      );
      const res = await fetch(url, {
        method: 'GET',
        headers: this.buildAuthHeaders(),
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 404) {
        return out;
      }
      const rawText = await res.text().catch(() => '');
      if (!res.ok) {
        const err = extractRestErrorMessage(rawText, res.status);
        throw new Error(`${err.errorCode}: ${err.message}`);
      }
      const data = JSON.parse(rawText) as {
        documents?: Array<{ name?: string; fields?: Record<string, any> }>;
        nextPageToken?: string;
      };
      for (const d of data.documents || []) {
        out.push(decodeRestDocument(d));
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  private async runEqualQuery(
    collectionId: string,
    fieldPath: string,
    stringValue: string
  ): Promise<Array<Record<string, any>>> {
    const url = this.appendKeyIfPublic(`${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:runQuery`);
    const res = await fetch(url, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const rows = JSON.parse(rawText) as Array<{ document?: { name?: string; fields?: Record<string, any> } }>;
    return (Array.isArray(rows) ? rows : [])
      .filter((r) => Boolean(r?.document))
      .map((r) => decodeRestDocument(r.document!));
  }

  private async commitWrites(
    writes: Array<{
      collectionName: string;
      docId: string;
      fields: Record<string, any>;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
      currentDocument?: { exists?: boolean; updateTime?: string };
    }>
  ): Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }> {
    const commitUrl = `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:commit`;
    const dbRoot = this.getRawDbRoot();

    const formattedWrites = writes.map((w) => {
      const encodedFields: Record<string, any> = {};
      for (const [k, v] of Object.entries(w.fields)) {
        if (v !== undefined) {
          encodedFields[k] = encodeRestField(v);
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

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ writes: formattedWrites }),
      signal: AbortSignal.timeout(10000),
    });
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      return { ok: false, status: res.status, errorCode: err.errorCode, errorMessage: err.message };
    }
    return { ok: true, status: res.status };
  }

  private async deleteDocument(collectionName: string, docId: string): Promise<void> {
    const url = `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents/${encodeURIComponent(
      collectionName
    )}/${encodeURIComponent(docId)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: this.buildAuthHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404 || res.ok) return;
    const rawText = await res.text().catch(() => '');
    const err = extractRestErrorMessage(rawText, res.status);
    throw new Error(`${err.errorCode}: ${err.message}`);
  }

  public async getUserAccountStatus(
    uid: string
  ): Promise<{ exists: boolean; accountStatus: string; name?: string; email?: string }> {
    const docSnap = await this.getDocument('users', uid);
    if (!docSnap.exists || !docSnap.data) {
      return { exists: false, accountStatus: 'active' };
    }
    const data = docSnap.data;
    return {
      exists: true,
      accountStatus: String(data.accountStatus || 'active').trim().toLowerCase(),
      name: String(data.name || data.displayName || '').trim(),
      email: String(data.email || '').trim().toLowerCase(),
    };
  }

  public async getWallet(uid: string): Promise<RechargeWalletSnapshot> {
    const docSnap = await this.getDocument('resellerWallets', uid);
    const normalized = normalizeWalletSnapshot(uid, docSnap.data, docSnap.exists);
    if (docSnap.updateTime) {
      normalized.updateTime = docSnap.updateTime;
    }
    return normalized;
  }

  public async reserveForOrder(params: RechargeReserveTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    deduplicated?: boolean;
    existingOrder?: MobileRechargeOrderRecord;
    existingHoldTxn?: WalletTransactionRecord | null;
    balanceBeforeBdt?: number;
    balanceAfterBdt?: number;
  }> {
    const { uid, order, holdTxn, requestFingerprint, isAutomaticMode } = params;
    const amountPoisha = bdtToPoisha(order.amountBdt);
    const idemKey = `${uid}:${order.idempotencyKey}`;

    const existingIdem = this.idempotencyStore.get(idemKey);
    if (existingIdem) {
      if (existingIdem.fingerprint !== requestFingerprint) {
        return {
          ok: false,
          statusCode: 409,
          errorCode: 'IDEMPOTENCY_CONFLICT',
          messageBn:
            'একই Idempotency Key ব্যবহার করে ভিন্ন রিচার্জ তথ্য পাঠানো হয়েছে (Conflict)। অনুগ্রহ করে নতুন করে চেষ্টা করুন।',
        };
      }
      const [existingOrderSnap, existingHoldSnap] = await Promise.all([
        this.getDocument('mobileRechargeOrders', existingIdem.orderId),
        this.getDocument('walletTransactions', `RCH-HOLD-${existingIdem.orderId}`),
      ]);
      if (existingOrderSnap.exists && existingOrderSnap.data) {
        const normalizedExisting = normalizeOrderDoc(existingOrderSnap.data);
        return {
          ok: true,
          statusCode: 200,
          deduplicated: true,
          existingOrder: normalizedExisting,
          existingHoldTxn: existingHoldSnap.exists && existingHoldSnap.data
            ? normalizeWalletTransactionDoc(existingHoldSnap.data)
            : null,
          balanceBeforeBdt: normalizedExisting.walletBalanceBeforeBdt,
          balanceAfterBdt: normalizedExisting.walletBalanceAfterHoldBdt,
          messageBn: 'এই রিচার্জ অনুরোধটি ইতিমধ্যে গৃহীত হয়েছে (Idempotent Replay)।',
        };
      }
    }

    const [walletSnap, existingHoldSnap] = await Promise.all([
      this.getDocument('resellerWallets', uid),
      this.getDocument('walletTransactions', holdTxn.transactionId),
    ]);

    let existingOrderSnap: { exists: boolean; data?: Record<string, any>; updateTime?: string } = {
      exists: false,
    };
    try {
      existingOrderSnap = await this.getDocument('mobileRechargeOrders', order.orderId);
    } catch (err: any) {
      const msg = String(err?.message || '');
      // Non-admin resellers get 403 on getDocument('mobileRechargeOrders', id) when resource == null
      if (!msg.includes('PERMISSION_DENIED') && !msg.includes('HTTP_403')) {
        throw err;
      }
    }

    if (!existingOrderSnap.exists && order.idempotencyKey) {
      const userOrders = await this.runEqualQuery('mobileRechargeOrders', 'ownerUid', uid);
      const matchedByIdem = userOrders.find(
        (doc) => String(doc.idempotencyKey || '') === String(order.idempotencyKey)
      );
      if (matchedByIdem) {
        existingOrderSnap = { exists: true, data: matchedByIdem };
      }
    }

    if (existingOrderSnap.exists && existingOrderSnap.data) {
      const normalizedExisting = normalizeOrderDoc(existingOrderSnap.data);
      if (normalizedExisting.ownerUid === uid && normalizedExisting.idempotencyKey === order.idempotencyKey) {
        const existingFp = crypto
          .createHash('sha256')
          .update(
            `${normalizedExisting.ownerUid}|${normalizedExisting.operatorId}|${normalizedExisting.mobileNumber}|${normalizedExisting.rechargeType}|${bdtToPoisha(normalizedExisting.amountBdt)}`,
            'utf8'
          )
          .digest('hex');
        if (existingFp !== requestFingerprint) {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            messageBn:
              'একই Idempotency Key ব্যবহার করে ভিন্ন রিচার্জ তথ্য পাঠানো হয়েছে (Conflict)। অনুগ্রহ করে নতুন করে চেষ্টা করুন।',
          };
        }
        const holdForExistingSnap =
          existingHoldSnap.exists && existingHoldSnap.data
            ? existingHoldSnap
            : await this.getDocument(
                'walletTransactions',
                normalizedExisting.walletHoldTxnId || `RCH-HOLD-${normalizedExisting.orderId}`
              );
        this.idempotencyStore.set(idemKey, {
          orderId: normalizedExisting.orderId,
          fingerprint: existingFp,
        });
        return {
          ok: true,
          statusCode: 200,
          deduplicated: true,
          existingOrder: normalizedExisting,
          existingHoldTxn:
            holdForExistingSnap.exists && holdForExistingSnap.data
              ? normalizeWalletTransactionDoc(holdForExistingSnap.data)
              : null,
          balanceBeforeBdt: normalizedExisting.walletBalanceBeforeBdt,
          balanceAfterBdt: normalizedExisting.walletBalanceAfterHoldBdt,
          messageBn: 'এই রিচার্জ অনুরোধটি ইতিমধ্যে গৃহীত হয়েছে (Idempotent Replay)।',
        };
      }
    }

    if (!walletSnap.exists || !walletSnap.data) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INSUFFICIENT_WALLET_BALANCE',
        balanceBeforeBdt: 0,
        messageBn:
          'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।',
      };
    }

    const walletData = walletSnap.data;
    const balanceBeforePoisha = bdtToPoisha(Number(walletData.availableBalanceBdt) || 0);
    const prevAdjustedPoisha = bdtToPoisha(Number(walletData.totalAdjustedBdt) || 0);

    if (balanceBeforePoisha < amountPoisha) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INSUFFICIENT_WALLET_BALANCE',
        balanceBeforeBdt: poishaToBdt(balanceBeforePoisha),
        messageBn:
          'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।',
      };
    }

    if (existingOrderSnap.exists || existingHoldSnap.exists) {
      return {
        ok: false,
        statusCode: 409,
        errorCode: 'ORDER_ID_COLLISION',
        balanceBeforeBdt: poishaToBdt(balanceBeforePoisha),
        messageBn: 'অর্ডার আইডি কনফ্লিক্ট ঘটেছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।',
      };
    }

    const balanceAfterPoisha = balanceBeforePoisha - amountPoisha;
    const nextAdjustedPoisha = prevAdjustedPoisha - amountPoisha;
    const balanceBeforeBdt = poishaToBdt(balanceBeforePoisha);
    const balanceAfterBdt = poishaToBdt(balanceAfterPoisha);
    const nextAdjustedBdt = poishaToBdt(nextAdjustedPoisha);

    const persistedOrder: MobileRechargeOrderRecord = {
      ...order,
      status: isAutomaticMode ? 'processing' : 'pending',
      walletBalanceBeforeBdt: balanceBeforeBdt,
      walletBalanceAfterHoldBdt: balanceAfterBdt,
      walletPaymentStatus: 'reserved',
      walletSyncStatus: 'synced',
      commissionCredited: false,
      commissionWalletTxnId: '',
      commissionReversed: false,
      commissionReversalTxnId: '',
      providerResponseVerified: false,
      completedByAdminUid: '',
      completedByAdminEmail: '',
      completedAt: '',
      adminNote: '',
    };

    const persistedHoldTxn: Record<string, any> = {
      transactionId: holdTxn.transactionId,
      resellerUid: uid,
      orderId: order.orderId,
      withdrawalRequestId: '',
      type: 'mobile_recharge_payment_reserve',
      direction: 'debit',
      amount: poishaToBdt(amountPoisha),
      balanceAfterBdt,
      currency: 'BDT',
      status: 'reserved',
      description: holdTxn.description,
      processedBy: uid,
      idempotencyKey: holdTxn.idempotencyKey,
      commissionSource: holdTxn.commissionSource || `Mobile Recharge (${order.operatorNameEn})`,
      commissionPercentage: order.commissionRatePercentSnapshot,
    };

    const commitRes = await this.commitWrites([
      {
        collectionName: 'resellerWallets',
        docId: uid,
        fields: {
          availableBalanceBdt: balanceAfterBdt,
          totalAdjustedBdt: nextAdjustedBdt,
          lastMobileRechargeOrderId: order.orderId,
        },
        updateMaskFields: [
          'availableBalanceBdt',
          'totalAdjustedBdt',
          'lastMobileRechargeOrderId',
          'updatedAt',
        ],
        serverTimestampFields: ['updatedAt'],
        currentDocument: walletSnap.updateTime
          ? { updateTime: walletSnap.updateTime }
          : { exists: true },
      },
      {
        collectionName: 'walletTransactions',
        docId: holdTxn.transactionId,
        fields: persistedHoldTxn,
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      },
      {
        collectionName: 'mobileRechargeOrders',
        docId: order.orderId,
        fields: Object.fromEntries(
          Object.entries(persistedOrder).filter(([, v]) => v !== undefined)
        ),
        currentDocument: { exists: false },
      },
    ]);

    if (!commitRes.ok) {
      throw new Error(commitRes.errorMessage || commitRes.errorCode || 'Firestore transaction failed');
    }

    this.idempotencyStore.set(idemKey, {
      orderId: order.orderId,
      fingerprint: requestFingerprint,
    });

    return {
      ok: true,
      statusCode: 201,
      deduplicated: false,
      balanceBeforeBdt,
      balanceAfterBdt,
    };
  }

  public async updateAutomaticDispatchOutcome(params: {
    orderId: string;
    status: MobileRechargeOrderStatus;
    providerTransactionId: string;
    providerResponseStatus: string;
    providerResponseMessage: string;
    providerResponseVerified: boolean;
    statusEvent: MobileRechargeOrderStatusEvent;
    updatedAt: string;
  }): Promise<{ ok: boolean; order?: MobileRechargeOrderRecord }> {
    const orderSnap = await this.getDocument('mobileRechargeOrders', params.orderId);
    if (!orderSnap.exists || !orderSnap.data) {
      throw new Error(`Order ${params.orderId} not found in Firestore`);
    }
    const current = normalizeOrderDoc(orderSnap.data);
    const next: MobileRechargeOrderRecord = {
      ...current,
      status: params.status,
      providerTransactionId: params.providerTransactionId || current.providerTransactionId,
      providerResponseStatus: params.providerResponseStatus,
      providerResponseMessage: params.providerResponseMessage,
      providerResponseVerified: params.providerResponseVerified,
      updatedAt: params.updatedAt,
      statusHistory: [...(current.statusHistory || []), params.statusEvent].slice(-40),
    };
    const res = await this.commitWrites([
      {
        collectionName: 'mobileRechargeOrders',
        docId: params.orderId,
        fields: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)),
        currentDocument: orderSnap.updateTime ? { updateTime: orderSnap.updateTime } : { exists: true },
      },
    ]);
    if (!res.ok) {
      throw new Error(res.errorMessage || res.errorCode || 'Failed to update order status');
    }
    return { ok: true, order: next };
  }

  public async finalizeAndCreditCommission(params: RechargeFinalizeTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    finalizeTxn?: WalletTransactionRecord | null;
    commissionTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }> {
    const orderSnap = await this.getDocument('mobileRechargeOrders', params.orderId);
    if (!orderSnap.exists || !orderSnap.data) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
      };
    }
    const order = normalizeOrderDoc(orderSnap.data);
    const replayId = params.callbackReplayKey
      ? buildCallbackReplayDocId({
          orderId: params.orderId,
          providerTransactionId: params.providerTransactionId || '',
          status: params.targetStatus,
        })
      : '';
    if (replayId && this.callbackReplayStore.has(replayId)) {
      return {
        ok: true,
        statusCode: 200,
        duplicateIgnored: true,
        order,
        finalizeTxn: null,
        commissionTxn: null,
        messageBn: 'ডুপ্লিকেট কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
      };
    }

    const mode = order.fulfillmentMode || 'manual';
    const isAlreadyCompleted = order.status === 'completed' || order.status === 'successful';
    if (order.status === 'failed' || order.status === 'cancelled' || order.status === 'refunded') {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'INVALID_STATUS_TRANSITION',
        messageBn: `${order.status} অবস্থায় থাকা অর্ডার Completed করা যাবে না।`,
      };
    }

    const effectiveVerified = order.providerResponseVerified || Boolean(params.providerResponseVerified);
    const effectiveProviderTxnId = String(params.providerTransactionId || '').trim() || order.providerTransactionId;
    const isAuthorizedManualFallback =
      mode === 'automatic' &&
      Boolean(params.allowManualFallback) &&
      params.actorRole === 'admin' &&
      Boolean(String(params.adminNote || '').trim()) &&
      (order.status === 'pending' || order.status === 'processing');

    if (mode === 'automatic' && !isAuthorizedManualFallback && (!effectiveVerified || !effectiveProviderTxnId)) {
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'UNVERIFIED_PROVIDER_CONFIRMATION',
        messageBn:
          'নিরাপত্তা নীতি: Automatic API মোডের অর্ডারে যাচাইকৃত Provider API রেসপন্স ও Provider Txn ID ছাড়া Successful/Completed করা যাবে না।',
      };
    }

    const finalizeTxnId = `RCH-FIN-${params.orderId}`;
    const commTxnId = `WTX-RCH-${params.orderId}`;
    const holdTxnId = order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`;

    const [walletSnap, holdSnap, finSnap, commSnap] = await Promise.all([
      this.getDocument('resellerWallets', order.ownerUid),
      this.getDocument('walletTransactions', holdTxnId),
      this.getDocument('walletTransactions', finalizeTxnId),
      this.getDocument('walletTransactions', commTxnId),
    ]);

    if (!walletSnap.exists || !walletSnap.data) {
      return {
        ok: false,
        statusCode: 500,
        errorCode: 'WALLET_NOT_FOUND',
        messageBn: 'রিসেলারের Main Reseller Wallet খুঁজে পাওয়া যায়নি।',
      };
    }

    if (
      (isAlreadyCompleted || order.commissionCredited) &&
      finSnap.exists &&
      (!order.commissionEligible || commSnap.exists || bdtToPoisha(order.commissionAmountBdt) <= 0)
    ) {
      if (params.isCallback) {
        return {
          ok: true,
          statusCode: 200,
          duplicateIgnored: true,
          order,
          finalizeTxn: null,
          commissionTxn: null,
          messageBn: 'ডুপ্লিকেট সফল কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
        };
      }
      return {
        ok: false,
        statusCode: 409,
        errorCode: 'ALREADY_COMPLETED',
        messageBn:
          'এই রিচার্জ অর্ডারটি ইতিমধ্যে Completed হিসেবে সম্পন্ন হয়েছে এবং কমিশন একবার ক্রেডিট হয়েছে (ডুপ্লিকেট ক্রেডিট অনুমোদিত নয়)।',
      };
    }

    const wData = walletSnap.data;
    const prevBalPoisha = bdtToPoisha(Number(wData.availableBalanceBdt) || 0);
    const prevCreditedPoisha = bdtToPoisha(Number(wData.totalCreditedEarningsBdt) || 0);
    const prevSettledPoisha = bdtToPoisha(
      Number(wData.settledProfitBdt ?? wData.totalCreditedEarningsBdt) || 0
    );

    const rateBasisPoints = Math.round(
      Math.max(0, Math.min(25, Number(order.commissionRatePercentSnapshot) || 0)) * 100
    );
    const orderAmountPoisha = bdtToPoisha(order.amountBdt);
    const computedCommPoisha = order.commissionEligible
      ? Math.round((orderAmountPoisha * rateBasisPoints) / 10000)
      : 0;
    const commPoisha = computedCommPoisha > 0 ? computedCommPoisha : bdtToPoisha(order.commissionAmountBdt);

    const shouldCreditCommission =
      order.commissionEligible && commPoisha > 0 && !order.commissionCredited && !commSnap.exists;

    const nextBalPoisha = prevBalPoisha + (shouldCreditCommission ? commPoisha : 0);
    const nextCreditedPoisha = prevCreditedPoisha + (shouldCreditCommission ? commPoisha : 0);
    const nextSettledPoisha = prevSettledPoisha + (shouldCreditCommission ? commPoisha : 0);

    const prevBalBdt = poishaToBdt(prevBalPoisha);
    const nextBalBdt = poishaToBdt(nextBalPoisha);
    const nextCreditedBdt = poishaToBdt(nextCreditedPoisha);
    const nextSettledBdt = poishaToBdt(nextSettledPoisha);
    const commBdt = poishaToBdt(commPoisha);
    const ts = params.statusEvent.createdAt || new Date().toISOString();
    const effectiveStatus: MobileRechargeOrderStatus =
      mode === 'manual' || isAuthorizedManualFallback
        ? 'completed'
        : params.targetStatus === 'completed'
          ? 'completed'
          : 'successful';

    const writes: Array<{
      collectionName: string;
      docId: string;
      fields: Record<string, any>;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
      currentDocument?: { exists?: boolean; updateTime?: string };
    }> = [];

    if (holdSnap.exists && String(holdSnap.data?.status || '') !== 'completed') {
      writes.push({
        collectionName: 'walletTransactions',
        docId: holdTxnId,
        fields: { ...(holdSnap.data || {}), status: 'completed' },
        updateMaskFields: ['status', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
      });
    }

    let createdFinalizeTxn: WalletTransactionRecord | null = null;
    if (!finSnap.exists) {
      createdFinalizeTxn = {
        transactionId: finalizeTxnId,
        resellerUid: order.ownerUid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'mobile_recharge_payment_finalize',
        direction: 'debit',
        amount: poishaToBdt(orderAmountPoisha),
        balanceAfterBdt: prevBalBdt,
        currency: 'BDT',
        status: 'completed',
        description: params.finalizeTxnDescription,
        processedBy:
          mode === 'manual'
            ? `manual_recharge_admin_${params.actorUid || 'admin'}`
            : isAuthorizedManualFallback
              ? `manual_fallback_admin_${params.actorUid || 'admin'}`
              : 'mobile_recharge_provider_verified',
        idempotencyKey: `idem_rch_fin_${order.orderId}`,
        commissionSource: `Mobile Recharge (${order.operatorNameEn})`,
        commissionPercentage: order.commissionRatePercentSnapshot,
        createdAt: ts,
        updatedAt: ts,
      };
      writes.push({
        collectionName: 'walletTransactions',
        docId: finalizeTxnId,
        fields: { ...createdFinalizeTxn },
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      });
    }

    let createdCommTxn: WalletTransactionRecord | null = null;
    if (shouldCreditCommission) {
      writes.push({
        collectionName: 'resellerWallets',
        docId: order.ownerUid,
        fields: {
          availableBalanceBdt: nextBalBdt,
          totalCreditedEarningsBdt: nextCreditedBdt,
          settledProfitBdt: nextSettledBdt,
        },
        updateMaskFields: [
          'availableBalanceBdt',
          'totalCreditedEarningsBdt',
          'settledProfitBdt',
          'updatedAt',
        ],
        serverTimestampFields: ['updatedAt'],
        currentDocument: walletSnap.updateTime ? { updateTime: walletSnap.updateTime } : { exists: true },
      });

      createdCommTxn = {
        transactionId: commTxnId,
        resellerUid: order.ownerUid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'mobile_recharge_commission_credit',
        direction: 'credit',
        amount: commBdt,
        balanceAfterBdt: nextBalBdt,
        currency: 'BDT',
        status: 'completed',
        description: params.commissionTxnDescription,
        processedBy: 'mobile_recharge_commission',
        idempotencyKey: `idem_rch_comm_${order.orderId}`,
        commissionSource: `Mobile Recharge (${order.operatorNameEn})`,
        commissionPercentage: order.commissionRatePercentSnapshot,
        createdAt: ts,
        updatedAt: ts,
      };
      writes.push({
        collectionName: 'walletTransactions',
        docId: commTxnId,
        fields: { ...createdCommTxn },
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      });
    }

    const nextOrder: MobileRechargeOrderRecord = {
      ...order,
      status: effectiveStatus,
      providerTransactionId: effectiveProviderTxnId,
      providerResponseStatus:
        params.providerResponseStatus || order.providerResponseStatus || effectiveStatus.toUpperCase(),
      providerResponseMessage: params.providerResponseMessage || order.providerResponseMessage,
      providerResponseVerified: effectiveVerified,
      adminNote: params.adminNote !== undefined ? params.adminNote : order.adminNote,
      ...(params.actorRole === 'admin'
        ? {
            completedByAdminUid: params.actorUid || '',
            completedByAdminEmail: params.actorEmail || '',
            completedAt: ts,
          }
        : {}),
      walletPaymentStatus: 'finalized',
      walletFinalizeTxnId: finalizeTxnId,
      walletSyncStatus: 'synced',
      ...(shouldCreditCommission || order.commissionCredited
        ? {
            commissionCredited: true,
            commissionStatus: 'credited' as const,
            commissionWalletTxnId: order.commissionWalletTxnId || commTxnId,
            commissionCreditedAt: order.commissionCreditedAt || ts,
          }
        : {}),
      updatedAt: ts,
      statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
    };

    writes.push({
      collectionName: 'mobileRechargeOrders',
      docId: params.orderId,
      fields: Object.fromEntries(Object.entries(nextOrder).filter(([, v]) => v !== undefined)),
      currentDocument: orderSnap.updateTime ? { updateTime: orderSnap.updateTime } : { exists: true },
    });

    const commitRes = await this.commitWrites(writes);
    if (!commitRes.ok) {
      throw new Error(commitRes.errorMessage || commitRes.errorCode || 'Failed to finalize order');
    }

    if (replayId) this.callbackReplayStore.add(replayId);

    return {
      ok: true,
      statusCode: 200,
      order: nextOrder,
      finalizeTxn: createdFinalizeTxn || (finSnap.exists && finSnap.data ? normalizeWalletTransactionDoc(finSnap.data) : null),
      commissionTxn: createdCommTxn || (commSnap.exists && commSnap.data ? normalizeWalletTransactionDoc(commSnap.data) : null),
      walletBalanceAfterBdt: nextBalBdt,
    };
  }

  public async refundHeldOrder(params: RechargeRefundTransactionParams): Promise<{
    ok: boolean;
    statusCode?: number;
    errorCode?: string;
    messageBn?: string;
    duplicateIgnored?: boolean;
    order?: MobileRechargeOrderRecord;
    refundTxn?: WalletTransactionRecord | null;
    commissionReversalTxn?: WalletTransactionRecord | null;
    walletBalanceAfterBdt?: number;
  }> {
    const orderSnap = await this.getDocument('mobileRechargeOrders', params.orderId);
    if (!orderSnap.exists || !orderSnap.data) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
      };
    }
    const order = normalizeOrderDoc(orderSnap.data);
    const replayId = params.callbackReplayKey
      ? buildCallbackReplayDocId({
          orderId: params.orderId,
          providerTransactionId: params.providerTransactionId || '',
          status: params.targetStatus,
        })
      : '';
    if (replayId && this.callbackReplayStore.has(replayId)) {
      return {
        ok: true,
        statusCode: 200,
        duplicateIgnored: true,
        order,
        refundTxn: null,
        commissionReversalTxn: null,
        messageBn: 'ডুপ্লিকেট রিফান্ড কলব্যাক নিরাপদভাবে উপেক্ষা করা হয়েছে।',
      };
    }

    const isAlreadyCompleted = order.status === 'completed' || order.status === 'successful';
    if (
      (params.targetStatus === 'failed' || params.targetStatus === 'cancelled') &&
      (isAlreadyCompleted || order.commissionCredited)
    ) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'CANNOT_FAIL_COMPLETED_ORDER',
        messageBn:
          'ইতিমধ্যে Completed ও কমিশন ক্রেডিট হওয়া অর্ডার Failed/Cancelled করা যাবে না। প্রয়োজনে Refunded ব্যবহার করুন।',
      };
    }

    const refundTxnId = `RCH-REF-${params.orderId}`;
    const commTxnId = `WTX-RCH-${params.orderId}`;
    const revTxnId = `WTX-RCHREV-${params.orderId}`;
    const holdTxnId = order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`;

    const [walletSnap, holdSnap, refundSnap, commSnap, revSnap] = await Promise.all([
      this.getDocument('resellerWallets', order.ownerUid),
      this.getDocument('walletTransactions', holdTxnId),
      this.getDocument('walletTransactions', refundTxnId),
      this.getDocument('walletTransactions', commTxnId),
      this.getDocument('walletTransactions', revTxnId),
    ]);

    if (!walletSnap.exists || !walletSnap.data) {
      return {
        ok: false,
        statusCode: 500,
        errorCode: 'WALLET_NOT_FOUND',
        messageBn: 'রিসেলারের Main Reseller Wallet খুঁজে পাওয়া যায়নি।',
      };
    }

    const principalWasHeld =
      holdSnap.exists ||
      order.walletPaymentStatus === 'reserved' ||
      order.walletPaymentStatus === 'finalized' ||
      order.walletPaymentStatus === 'refunded';
    const needPrincipalRefund =
      principalWasHeld &&
      !refundSnap.exists &&
      order.walletPaymentStatus !== 'not_applicable' &&
      order.walletPaymentStatus !== 'refunded';

    const commWasCredited = Boolean(order.commissionCredited || commSnap.exists);
    const creditedCommPoisha = commSnap.exists && commSnap.data
      ? bdtToPoisha(Number(commSnap.data.amount) || 0)
      : bdtToPoisha(order.commissionAmountBdt);
    const needCommissionReversal =
      commWasCredited && creditedCommPoisha > 0 && !order.commissionReversed && !revSnap.exists;

    if (
      !needPrincipalRefund &&
      !needCommissionReversal &&
      (params.targetStatus === 'failed' || params.targetStatus === 'cancelled') &&
      (order.status === 'failed' || order.status === 'cancelled' || order.walletPaymentStatus === 'refunded')
    ) {
      if (params.isCallback) {
        return { ok: true, statusCode: 200, duplicateIgnored: true, order, refundTxn: null, commissionReversalTxn: null };
      }
      return {
        ok: false,
        statusCode: 409,
        errorCode: 'ALREADY_FAILED_OR_REFUNDED',
        messageBn: 'এই অর্ডারটি ইতিমধ্যে Failed/Cancelled ও রিফান্ড সম্পন্ন হয়েছে (ডুপ্লিকেট রিফান্ড অনুমোদিত নয়)।',
      };
    }

    const wData = walletSnap.data;
    if (!needPrincipalRefund && !needCommissionReversal && order.status === params.targetStatus) {
      return {
        ok: true,
        statusCode: 200,
        duplicateIgnored: Boolean(params.isCallback),
        order,
        refundTxn: null,
        commissionReversalTxn: null,
        walletBalanceAfterBdt: poishaToBdt(bdtToPoisha(Number(wData.availableBalanceBdt) || 0)),
      };
    }

    const prevBalPoisha = bdtToPoisha(Number(wData.availableBalanceBdt) || 0);
    const prevAdjPoisha = bdtToPoisha(Number(wData.totalAdjustedBdt) || 0);
    const prevCreditedPoisha = bdtToPoisha(Number(wData.totalCreditedEarningsBdt) || 0);
    const prevSettledPoisha = bdtToPoisha(
      Number(wData.settledProfitBdt ?? wData.totalCreditedEarningsBdt) || 0
    );

    const refundPoisha = needPrincipalRefund ? bdtToPoisha(order.amountBdt) : 0;
    const reversalPoisha = needCommissionReversal ? creditedCommPoisha : 0;
    const creditedReductionPoisha = Math.min(prevCreditedPoisha, reversalPoisha);
    const overflowReversalPoisha = reversalPoisha - creditedReductionPoisha;

    const nextBalPoisha = prevBalPoisha + refundPoisha - reversalPoisha;
    const nextAdjPoisha = prevAdjPoisha + refundPoisha - overflowReversalPoisha;
    const nextCreditedPoisha = prevCreditedPoisha - creditedReductionPoisha;
    const nextSettledPoisha = Math.max(0, prevSettledPoisha - creditedReductionPoisha);

    const nextBalBdt = poishaToBdt(nextBalPoisha);
    const nextAdjBdt = poishaToBdt(nextAdjPoisha);
    const nextCreditedBdt = poishaToBdt(nextCreditedPoisha);
    const nextSettledBdt = poishaToBdt(nextSettledPoisha);
    const ts = params.statusEvent.createdAt || new Date().toISOString();

    const writes: Array<{
      collectionName: string;
      docId: string;
      fields: Record<string, any>;
      updateMaskFields?: string[];
      serverTimestampFields?: string[];
      currentDocument?: { exists?: boolean; updateTime?: string };
    }> = [];

    if (refundPoisha > 0 || reversalPoisha > 0) {
      writes.push({
        collectionName: 'resellerWallets',
        docId: order.ownerUid,
        fields: {
          availableBalanceBdt: nextBalBdt,
          totalAdjustedBdt: nextAdjBdt,
          totalCreditedEarningsBdt: nextCreditedBdt,
          settledProfitBdt: nextSettledBdt,
        },
        updateMaskFields: [
          'availableBalanceBdt',
          'totalAdjustedBdt',
          'totalCreditedEarningsBdt',
          'settledProfitBdt',
          'updatedAt',
        ],
        serverTimestampFields: ['updatedAt'],
        currentDocument: walletSnap.updateTime ? { updateTime: walletSnap.updateTime } : { exists: true },
      });
    }

    if (holdSnap.exists && String(holdSnap.data?.status || '') !== 'reversed') {
      writes.push({
        collectionName: 'walletTransactions',
        docId: holdTxnId,
        fields: { ...(holdSnap.data || {}), status: 'reversed' },
        updateMaskFields: ['status', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
      });
    }

    let createdRefundTxn: WalletTransactionRecord | null = null;
    if (needPrincipalRefund) {
      createdRefundTxn = {
        transactionId: refundTxnId,
        resellerUid: order.ownerUid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'mobile_recharge_refund',
        direction: 'credit',
        amount: poishaToBdt(refundPoisha),
        balanceAfterBdt: nextBalBdt,
        currency: 'BDT',
        status: 'completed',
        description: `মোবাইল রিচার্জ রিফান্ড (${order.operatorNameEn} ${order.maskedMobileNumber} · অর্ডার #${order.orderId}) — ${params.reason}`.slice(0, 390),
        processedBy: 'mobile_recharge_refund',
        idempotencyKey: `idem_rch_ref_${order.orderId}`,
        commissionSource: `Mobile Recharge Refund (${order.operatorNameEn})`,
        commissionPercentage: 0,
        createdAt: ts,
        updatedAt: ts,
      };
      writes.push({
        collectionName: 'walletTransactions',
        docId: refundTxnId,
        fields: { ...createdRefundTxn },
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      });
    }

    let createdRevTxn: WalletTransactionRecord | null = null;
    if (needCommissionReversal) {
      createdRevTxn = {
        transactionId: revTxnId,
        resellerUid: order.ownerUid,
        orderId: order.orderId,
        withdrawalRequestId: '',
        type: 'mobile_recharge_commission_reversal',
        direction: 'debit',
        amount: poishaToBdt(reversalPoisha),
        balanceAfterBdt: nextBalBdt,
        currency: 'BDT',
        status: 'completed',
        description: `রিচার্জ রিফান্ড কমিশন রিভার্সাল (${order.orderId}) — ${params.reason}`.slice(0, 390),
        processedBy: 'mobile_recharge_refund_reversal',
        idempotencyKey: `idem_rch_rev_${order.orderId}`,
        commissionSource: `Mobile Recharge Reversal (${order.operatorNameEn})`,
        commissionPercentage: order.commissionRatePercentSnapshot,
        createdAt: ts,
        updatedAt: ts,
      };
      writes.push({
        collectionName: 'walletTransactions',
        docId: revTxnId,
        fields: { ...createdRevTxn },
        serverTimestampFields: ['createdAt', 'updatedAt'],
        currentDocument: { exists: false },
      });
    }

    const nextOrder: MobileRechargeOrderRecord = {
      ...order,
      status: params.targetStatus,
      providerTransactionId: String(params.providerTransactionId || '').trim() || order.providerTransactionId,
      providerResponseStatus: params.providerResponseStatus || order.providerResponseStatus,
      providerResponseMessage: params.providerResponseMessage || order.providerResponseMessage,
      providerResponseVerified: order.providerResponseVerified || Boolean(params.providerResponseVerified),
      adminNote: params.adminNote !== undefined ? params.adminNote : order.adminNote,
      failureOrCancelReason: params.reason,
      walletPaymentStatus: 'refunded',
      walletRefundTxnId: refundTxnId,
      walletSyncStatus: 'synced',
      ...(commWasCredited
        ? {
            commissionReversed: true,
            commissionStatus: 'reversed' as const,
            commissionReversalTxnId: order.commissionReversalTxnId || revTxnId,
            commissionReversedAt: order.commissionReversedAt || ts,
          }
        : {}),
      updatedAt: ts,
      statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
    };

    writes.push({
      collectionName: 'mobileRechargeOrders',
      docId: params.orderId,
      fields: Object.fromEntries(Object.entries(nextOrder).filter(([, v]) => v !== undefined)),
      currentDocument: orderSnap.updateTime ? { updateTime: orderSnap.updateTime } : { exists: true },
    });

    const commitRes = await this.commitWrites(writes);
    if (!commitRes.ok) {
      throw new Error(commitRes.errorMessage || commitRes.errorCode || 'Failed to refund order');
    }

    if (replayId) this.callbackReplayStore.add(replayId);

    return {
      ok: true,
      statusCode: 200,
      order: nextOrder,
      refundTxn: createdRefundTxn,
      commissionReversalTxn: createdRevTxn,
      walletBalanceAfterBdt: nextBalBdt,
    };
  }

  public async setProcessingStatus(params: {
    orderId: string;
    nextStatus: MobileRechargeOrderStatus;
    providerTransactionId?: string;
    providerResponseStatus?: string;
    adminNote?: string;
    statusEvent: MobileRechargeOrderStatusEvent;
  }): Promise<{ ok: boolean; statusCode: number; errorCode?: string; messageBn?: string; order?: MobileRechargeOrderRecord }> {
    const snap = await this.getDocument('mobileRechargeOrders', params.orderId);
    if (!snap.exists || !snap.data) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'রিচার্জ অর্ডারটি খুঁজে পাওয়া যায়নি।',
      };
    }
    const order = normalizeOrderDoc(snap.data);
    if (
      order.status === 'completed' ||
      order.status === 'successful' ||
      order.status === 'failed' ||
      order.status === 'cancelled' ||
      order.status === 'refunded'
    ) {
      return {
        ok: false,
        statusCode: 409,
        errorCode: 'INVALID_STATUS_TRANSITION',
        messageBn: `${order.status} অবস্থায় থাকা অর্ডার পুনরায় ${params.nextStatus} করা যাবে না।`,
      };
    }
    const next: MobileRechargeOrderRecord = {
      ...order,
      status: params.nextStatus,
      providerTransactionId: String(params.providerTransactionId || '').trim() || order.providerTransactionId,
      providerResponseStatus: params.providerResponseStatus || order.providerResponseStatus,
      adminNote: params.adminNote !== undefined ? params.adminNote : order.adminNote,
      updatedAt: params.statusEvent.createdAt,
      statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
    };
    const commitRes = await this.commitWrites([
      {
        collectionName: 'mobileRechargeOrders',
        docId: params.orderId,
        fields: Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)),
        currentDocument: snap.updateTime ? { updateTime: snap.updateTime } : { exists: true },
      },
    ]);
    if (!commitRes.ok) {
      throw new Error(commitRes.errorMessage || commitRes.errorCode || 'Failed to update processing status');
    }
    return { ok: true, statusCode: 200, order: next };
  }

  public async getOrderById(orderId: string): Promise<MobileRechargeOrderRecord | null> {
    const snap = await this.getDocument('mobileRechargeOrders', orderId);
    if (!snap.exists || !snap.data) return null;
    return normalizeOrderDoc(snap.data);
  }

  public async listOrdersForReseller(uid: string): Promise<{
    orders: MobileRechargeOrderRecord[];
    walletTransactions: WalletTransactionRecord[];
  }> {
    const [orderRows, txnRows] = await Promise.all([
      this.runEqualQuery('mobileRechargeOrders', 'ownerUid', uid),
      this.runEqualQuery('walletTransactions', 'resellerUid', uid),
    ]);
    const orders = orderRows
      .map((d) => normalizeOrderDoc(d))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const walletTransactions = txnRows
      .map((d) => normalizeWalletTransactionDoc(d))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return { orders, walletTransactions };
  }

  public async listAllOrdersForAdmin(limitCount = 300): Promise<MobileRechargeOrderRecord[]> {
    const docs = await this.listCollection('mobileRechargeOrders');
    return docs
      .map((d) => normalizeOrderDoc(d))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limitCount);
  }

  public async getSettings(): Promise<MobileRechargeSettingsRecord | null> {
    const snap = await this.getDocument('mobileRechargeSettings', 'config');
    return snap.exists && snap.data ? (snap.data as MobileRechargeSettingsRecord) : null;
  }

  public async saveSettings(settings: MobileRechargeSettingsRecord): Promise<void> {
    const res = await this.commitWrites([
      {
        collectionName: 'mobileRechargeSettings',
        docId: 'config',
        fields: Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined)),
      },
    ]);
    if (!res.ok) {
      throw new Error(res.errorMessage || res.errorCode || 'Failed to save mobileRechargeSettings');
    }
  }

  public async getApiMetadata(): Promise<MobileRechargeApiPublicMetadata | null> {
    if (!this.idToken) return null;
    try {
      const snap = await this.getDocument('mobileRechargeApiConfig', 'config');
      return snap.exists && snap.data ? (snap.data as MobileRechargeApiPublicMetadata) : null;
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('PERMISSION_DENIED') || msg.includes('HTTP_403')) {
        return null;
      }
      throw err;
    }
  }

  public async saveApiMetadata(meta: MobileRechargeApiPublicMetadata): Promise<void> {
    const clean = sanitizeApiMetadataForFirestore(meta);
    const res = await this.commitWrites([
      {
        collectionName: 'mobileRechargeApiConfig',
        docId: 'config',
        fields: Object.fromEntries(Object.entries(clean).filter(([, v]) => v !== undefined)),
      },
    ]);
    if (!res.ok) {
      throw new Error(res.errorMessage || res.errorCode || 'Failed to save mobileRechargeApiConfig');
    }
  }

  public async listOffers(): Promise<MobileRechargeOfferRecord[]> {
    let docs: Array<Record<string, any>>;
    if (!this.idToken) {
      docs = await this.runEqualQuery('mobileRechargeOffers', 'publicationStatus', 'published');
    } else {
      try {
        docs = await this.listCollection('mobileRechargeOffers');
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg.includes('PERMISSION_DENIED') || msg.includes('HTTP_403')) {
          docs = await this.runEqualQuery('mobileRechargeOffers', 'publicationStatus', 'published');
        } else {
          throw err;
        }
      }
    }
    return docs
      .map((d) => d as MobileRechargeOfferRecord)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  public async saveOffer(offer: MobileRechargeOfferRecord): Promise<void> {
    const res = await this.commitWrites([
      {
        collectionName: 'mobileRechargeOffers',
        docId: offer.offerId,
        fields: Object.fromEntries(Object.entries(offer).filter(([, v]) => v !== undefined)),
      },
    ]);
    if (!res.ok) {
      throw new Error(res.errorMessage || res.errorCode || 'Failed to save mobileRechargeOffer');
    }
  }

  public async deleteOffer(offerId: string): Promise<void> {
    await this.deleteDocument('mobileRechargeOffers', offerId);
  }

  public async listAuditLogs(limitCount = 100): Promise<MobileRechargeAuditLogRecord[]> {
    const docs = await this.listCollection('mobileRechargeAuditLogs');
    return docs
      .map((d) => d as MobileRechargeAuditLogRecord)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limitCount);
  }

  public async appendAuditLog(
    log: MobileRechargeAuditLogRecord,
    adminAuditLog?: Record<string, unknown>
  ): Promise<void> {
    const writes: Array<{
      collectionName: string;
      docId: string;
      fields: Record<string, any>;
      serverTimestampFields?: string[];
    }> = [
      {
        collectionName: 'mobileRechargeAuditLogs',
        docId: log.logId,
        fields: Object.fromEntries(Object.entries(log).filter(([, v]) => v !== undefined)),
      },
    ];
    if (adminAuditLog) {
      writes.push({
        collectionName: 'adminAuditLogs',
        docId: log.logId,
        fields: { ...adminAuditLog },
        serverTimestampFields: ['createdAt'],
      });
    }
    const res = await this.commitWrites(writes);
    if (!res.ok) {
      throw new Error(res.errorMessage || res.errorCode || 'Failed to append recharge audit log');
    }
  }
}

export function createRestTokenRechargeBackend(
  options: RestTokenRechargeBackendOptions
): RestTokenRechargeBackend {
  return new RestTokenRechargeBackend(options);
}


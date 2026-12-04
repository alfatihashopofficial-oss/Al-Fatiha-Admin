import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MobileRechargeEngine,
  RechargeFinalizeTransactionParams,
  RechargeRefundTransactionParams,
  RechargeReserveTransactionParams,
  RechargeWalletBackend,
  RechargeWalletSnapshot,
  bdtToPoishaExact,
  poishaToBdtExact,
} from '../src/server/mobileRechargeEngine.js';
import { RestTokenRechargeBackend } from '../src/server/mobileRechargeFirestoreBackend.js';
import {
  invalidateTokenCache,
  startServer,
  verifiedTokenCache,
} from '../server.js';
import { MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN } from '../src/services/mobileRechargeService.js';
import type {
  MobileRechargeApiPublicMetadata,
  MobileRechargeAuditLogRecord,
  MobileRechargeOfferRecord,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargeSettingsRecord,
  WalletTransactionRecord,
} from '../src/types/commerce.js';

interface FaultInjectionState {
  readQuotaError: boolean;
  writeFailureError: boolean;
  holdCommitAbort: boolean;
  refundCommitAbort: boolean;
  finalizeCommissionAbort: boolean;
}

function createSharedAuthoritativeFirestoreSimulator(): RechargeWalletBackend & {
  faults: FaultInjectionState;
  creditDeposit: (uid: string, amountBdt: number) => Promise<void>;
  getWalletRaw: (uid: string) => RechargeWalletSnapshot;
  getOrderRaw: (orderId: string) => MobileRechargeOrderRecord | undefined;
  getTxnsForUser: (uid: string) => WalletTransactionRecord[];
} {
  const wallets = new Map<string, RechargeWalletSnapshot>();
  const orders = new Map<string, MobileRechargeOrderRecord>();
  const txns = new Map<string, WalletTransactionRecord>();
  const idempotency = new Map<string, { orderId: string; fingerprint: string }>();
  const callbackEvents = new Set<string>();
  const offers = new Map<string, MobileRechargeOfferRecord>();
  const auditLogs: MobileRechargeAuditLogRecord[] = [];
  let savedSettings: MobileRechargeSettingsRecord | null = null;
  let savedMeta: MobileRechargeApiPublicMetadata | null = null;
  let txChain: Promise<unknown> = Promise.resolve();

  const faults: FaultInjectionState = {
    readQuotaError: false,
    writeFailureError: false,
    holdCommitAbort: false,
    refundCommitAbort: false,
    finalizeCommissionAbort: false,
  };

  function runTx<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = txChain.then(() => fn());
    txChain = next.catch(() => {});
    return next;
  }

  function assertReadAllowed(opName: string) {
    if (faults.readQuotaError) {
      throw new Error(`Firestore ${opName} failed (429): RESOURCE_EXHAUSTED: Quota exceeded.`);
    }
  }

  function assertWriteAllowed(opName: string) {
    if (faults.readQuotaError) {
      throw new Error(`Firestore ${opName} failed (429): RESOURCE_EXHAUSTED: Quota exceeded.`);
    }
    if (faults.writeFailureError) {
      throw new Error(`Firestore ${opName} failed (503): UNAVAILABLE: Commit aborted by Firestore.`);
    }
  }

  function ensureWallet(uid: string): RechargeWalletSnapshot {
    const existing = wallets.get(uid);
    if (existing) return { ...existing };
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
    isAuthoritativeFirestore: true,
    faults,
    async creditDeposit(uid: string, amountBdt: number) {
      return runTx(() => {
        const cur = ensureWallet(uid);
        const amtPoisha = bdtToPoishaExact(amountBdt);
        const nextBal = poishaToBdtExact(bdtToPoishaExact(cur.availableBalanceBdt) + amtPoisha);
        const nextDep = poishaToBdtExact(bdtToPoishaExact(cur.totalDepositsBdt ?? 0) + amtPoisha);
        wallets.set(uid, {
          ...cur,
          hasWalletDocument: true,
          availableBalanceBdt: nextBal,
          totalDepositsBdt: nextDep,
          updatedAt: new Date().toISOString(),
        });
      });
    },
    getWalletRaw(uid: string) {
      return ensureWallet(uid);
    },
    getOrderRaw(orderId: string) {
      const ord = orders.get(orderId);
      return ord ? JSON.parse(JSON.stringify(ord)) : undefined;
    },
    getTxnsForUser(uid: string) {
      return Array.from(txns.values()).filter((t) => t.resellerUid === uid);
    },
    async getUserAccountStatus(uid: string) {
      assertReadAllowed('getUserAccountStatus');
      return {
        exists: true,
        accountStatus: 'active',
        name: `Reseller ${uid}`,
        email: `${uid}@example.com`,
      };
    },
    async getWallet(uid: string) {
      assertReadAllowed('getWallet');
      return ensureWallet(uid);
    },
    async reserveForOrder(params: RechargeReserveTransactionParams) {
      return runTx(() => {
        assertWriteAllowed('reserveForOrder');
        if (faults.holdCommitAbort) {
          throw new Error('Firestore transaction aborted during reserveForOrder commit (500 ABORTED)');
        }

        const key = `${params.uid}:${params.order.idempotencyKey}`;
        const existingIdem = idempotency.get(key);
        if (existingIdem) {
          if (existingIdem.fingerprint !== params.requestFingerprint) {
            return {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'একই Idempotency Key দিয়ে ভিন্ন রিচার্জ রিকোয়েস্ট পাঠানো হয়েছে।',
            };
          }
          const ord = orders.get(existingIdem.orderId);
          const h = ord ? txns.get(`RCH-HOLD-${ord.orderId}`) ?? null : null;
          return {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            existingOrder: ord ? JSON.parse(JSON.stringify(ord)) : undefined,
            existingHoldTxn: h ? JSON.parse(JSON.stringify(h)) : null,
            balanceBeforeBdt: ord?.walletBalanceBeforeBdt,
            balanceAfterBdt: ord?.walletBalanceAfterHoldBdt,
          };
        }

        const w = ensureWallet(params.uid);
        const balPoisha = bdtToPoishaExact(w.availableBalanceBdt);
        const amtPoisha = bdtToPoishaExact(params.order.amountBdt);
        if (!w.hasWalletDocument || balPoisha < amtPoisha) {
          return {
            ok: false,
            statusCode: 400,
            errorCode: 'INSUFFICIENT_WALLET_BALANCE',
            balanceBeforeBdt: poishaToBdtExact(balPoisha),
            messageBn: MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN,
          };
        }

        const balBeforeBdt = poishaToBdtExact(balPoisha);
        const balAfterBdt = poishaToBdtExact(balPoisha - amtPoisha);
        const nextAdjBdt = poishaToBdtExact(bdtToPoishaExact(w.totalAdjustedBdt) - amtPoisha);

        wallets.set(params.uid, {
          ...w,
          hasWalletDocument: true,
          availableBalanceBdt: balAfterBdt,
          totalAdjustedBdt: nextAdjBdt,
          updatedAt: new Date().toISOString(),
        });

        const persistedHold: WalletTransactionRecord = {
          ...params.holdTxn,
          balanceAfterBdt: balAfterBdt,
        };
        const persistedOrder: MobileRechargeOrderRecord = {
          ...params.order,
          status: params.isAutomaticMode ? 'processing' : 'pending',
          walletBalanceBeforeBdt: balBeforeBdt,
          walletBalanceAfterHoldBdt: balAfterBdt,
          walletPaymentStatus: 'reserved',
          walletSyncStatus: 'synced',
        };
        txns.set(persistedHold.transactionId, JSON.parse(JSON.stringify(persistedHold)));
        orders.set(persistedOrder.orderId, JSON.parse(JSON.stringify(persistedOrder)));
        idempotency.set(key, {
          orderId: persistedOrder.orderId,
          fingerprint: params.requestFingerprint,
        });
        return {
          ok: true,
          statusCode: 201,
          deduplicated: false,
          balanceBeforeBdt: balBeforeBdt,
          balanceAfterBdt: balAfterBdt,
        };
      });
    },
    async updateAutomaticDispatchOutcome(params) {
      return runTx(() => {
        assertWriteAllowed('updateAutomaticDispatchOutcome');
        const cur = orders.get(params.orderId);
        if (!cur) throw new Error('Order not found');
        const next: MobileRechargeOrderRecord = {
          ...cur,
          status: params.status,
          providerTransactionId: params.providerTransactionId || cur.providerTransactionId,
          providerResponseStatus: params.providerResponseStatus,
          providerResponseMessage: params.providerResponseMessage,
          providerResponseVerified: params.providerResponseVerified,
          updatedAt: params.updatedAt,
          statusHistory: [...(cur.statusHistory || []), params.statusEvent].slice(-40),
        };
        orders.set(params.orderId, JSON.parse(JSON.stringify(next)));
        return { ok: true, order: JSON.parse(JSON.stringify(next)) };
      });
    },
    async finalizeAndCreditCommission(params: RechargeFinalizeTransactionParams) {
      return runTx(() => {
        assertWriteAllowed('finalizeAndCreditCommission');
        if (faults.finalizeCommissionAbort) {
          throw new Error('Firestore transaction aborted during finalizeAndCreditCommission (429 RESOURCE_EXHAUSTED)');
        }
        const order = orders.get(params.orderId);
        if (!order) {
          return { ok: false, statusCode: 404, errorCode: 'ORDER_NOT_FOUND', messageBn: 'Order not found' };
        }
        const cbKey = params.callbackReplayKey
          ? `${params.orderId}|${params.providerTransactionId || ''}|${params.targetStatus}`
          : '';
        if (cbKey && callbackEvents.has(cbKey)) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: true,
            order: JSON.parse(JSON.stringify(order)),
            finalizeTxn: null,
            commissionTxn: null,
          };
        }
        if (order.status === 'failed' || order.status === 'cancelled' || order.status === 'refunded') {
          return { ok: false, statusCode: 400, errorCode: 'INVALID_STATUS_TRANSITION', messageBn: 'Invalid transition' };
        }
        const mode = order.fulfillmentMode || 'manual';
        const verified = order.providerResponseVerified || Boolean(params.providerResponseVerified);
        const prvTxn = String(params.providerTransactionId || '').trim() || order.providerTransactionId;
        const isAuthorizedManualFallback =
          mode === 'automatic' &&
          Boolean(params.allowManualFallback) &&
          params.actorRole === 'admin' &&
          Boolean(String(params.adminNote || '').trim()) &&
          (order.status === 'pending' || order.status === 'processing');
        if (mode === 'automatic' && !isAuthorizedManualFallback && (!verified || !prvTxn)) {
          return {
            ok: false,
            statusCode: 403,
            errorCode: 'UNVERIFIED_PROVIDER_CONFIRMATION',
            messageBn: 'Unverified automatic confirmation',
          };
        }
        const finId = `RCH-FIN-${order.orderId}`;
        const commId = `WTX-RCH-${order.orderId}`;
        const alreadyComp = order.status === 'completed' || order.status === 'successful';
        if ((alreadyComp || order.commissionCredited) && txns.has(finId)) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: true,
            order: JSON.parse(JSON.stringify(order)),
            finalizeTxn: txns.get(finId) ?? null,
            commissionTxn: txns.get(commId) ?? null,
          };
        }
        const w = ensureWallet(order.ownerUid);
        const prevBalPoisha = bdtToPoishaExact(w.availableBalanceBdt);
        const commPoisha = bdtToPoishaExact(order.commissionAmountBdt);
        const creditNow = order.commissionEligible && commPoisha > 0 && !order.commissionCredited && !txns.has(commId);
        const nextBalBdt = poishaToBdtExact(prevBalPoisha + (creditNow ? commPoisha : 0));
        const ts = params.statusEvent.createdAt || new Date().toISOString();

        const holdTxn = txns.get(order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`);
        if (holdTxn) txns.set(holdTxn.transactionId, { ...holdTxn, status: 'completed', updatedAt: ts });

        const finTxn: WalletTransactionRecord = {
          transactionId: finId,
          resellerUid: order.ownerUid,
          orderId: order.orderId,
          withdrawalRequestId: '',
          type: 'mobile_recharge_payment_finalize',
          direction: 'debit',
          amount: order.amountBdt,
          balanceAfterBdt: poishaToBdtExact(prevBalPoisha),
          currency: 'BDT',
          status: 'completed',
          description: params.finalizeTxnDescription,
          processedBy: isAuthorizedManualFallback
            ? `manual_fallback_admin_${params.actorUid || 'admin'}`
            : mode === 'manual'
              ? `manual_${params.actorUid || 'admin'}`
              : 'provider',
          idempotencyKey: `idem_fin_${order.orderId}`,
          createdAt: ts,
          updatedAt: ts,
        };
        if (!txns.has(finId)) txns.set(finId, finTxn);

        let commTxn: WalletTransactionRecord | null = null;
        if (creditNow) {
          wallets.set(order.ownerUid, {
            ...w,
            availableBalanceBdt: nextBalBdt,
            totalCreditedEarningsBdt: poishaToBdtExact(bdtToPoishaExact(w.totalCreditedEarningsBdt) + commPoisha),
            settledProfitBdt: poishaToBdtExact(bdtToPoishaExact(w.settledProfitBdt ?? 0) + commPoisha),
            updatedAt: ts,
          });
          commTxn = {
            transactionId: commId,
            resellerUid: order.ownerUid,
            orderId: order.orderId,
            withdrawalRequestId: '',
            type: 'mobile_recharge_commission_credit',
            direction: 'credit',
            amount: poishaToBdtExact(commPoisha),
            balanceAfterBdt: nextBalBdt,
            currency: 'BDT',
            status: 'completed',
            description: params.commissionTxnDescription,
            processedBy: 'mobile_recharge_commission',
            idempotencyKey: `idem_comm_${order.orderId}`,
            createdAt: ts,
            updatedAt: ts,
          };
          txns.set(commId, commTxn);
        }

        const effectiveStatus: MobileRechargeOrderStatus =
          mode === 'manual' || isAuthorizedManualFallback
            ? 'completed'
            : params.targetStatus === 'completed'
              ? 'completed'
              : 'successful';
        const nextOrder: MobileRechargeOrderRecord = {
          ...order,
          status: effectiveStatus,
          providerTransactionId: prvTxn,
          providerResponseStatus: params.providerResponseStatus || order.providerResponseStatus,
          providerResponseMessage: params.providerResponseMessage || order.providerResponseMessage,
          providerResponseVerified: isAuthorizedManualFallback ? false : verified,
          adminNote: params.adminNote !== undefined ? params.adminNote : order.adminNote,
          ...(params.actorRole === 'admin'
            ? {
                completedByAdminUid: params.actorUid || '',
                completedByAdminEmail: params.actorEmail || '',
                completedAt: ts,
              }
            : {}),
          walletPaymentStatus: 'finalized',
          walletFinalizeTxnId: finId,
          ...(creditNow || order.commissionCredited
            ? {
                commissionCredited: true,
                commissionStatus: 'credited' as const,
                commissionWalletTxnId: commId,
                commissionCreditedAt: ts,
              }
            : {}),
          updatedAt: ts,
          statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
        };
        orders.set(order.orderId, JSON.parse(JSON.stringify(nextOrder)));
        if (cbKey) callbackEvents.add(cbKey);
        return {
          ok: true,
          statusCode: 200,
          order: JSON.parse(JSON.stringify(nextOrder)),
          finalizeTxn: finTxn,
          commissionTxn: commTxn,
          walletBalanceAfterBdt: nextBalBdt,
        };
      });
    },
    async refundHeldOrder(params: RechargeRefundTransactionParams) {
      return runTx(() => {
        assertWriteAllowed('refundHeldOrder');
        if (faults.refundCommitAbort) {
          throw new Error('Firestore transaction aborted during refundHeldOrder (503 UNAVAILABLE)');
        }
        const order = orders.get(params.orderId);
        if (!order) {
          return { ok: false, statusCode: 404, errorCode: 'ORDER_NOT_FOUND', messageBn: 'Order not found' };
        }
        const cbKey = params.callbackReplayKey
          ? `${params.orderId}|${params.providerTransactionId || ''}|${params.targetStatus}`
          : '';
        if (cbKey && callbackEvents.has(cbKey)) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: true,
            order: JSON.parse(JSON.stringify(order)),
            refundTxn: null,
            commissionReversalTxn: null,
          };
        }
        if (
          (params.targetStatus === 'failed' || params.targetStatus === 'cancelled') &&
          (order.status === 'completed' || order.status === 'successful' || order.commissionCredited)
        ) {
          return { ok: false, statusCode: 400, errorCode: 'CANNOT_FAIL_COMPLETED_ORDER', messageBn: 'Cannot fail completed order' };
        }
        const refId = `RCH-REF-${order.orderId}`;
        const commId = `WTX-RCH-${order.orderId}`;
        const revId = `WTX-RCHREV-${order.orderId}`;
        const needPrincipal =
          !txns.has(refId) && order.walletPaymentStatus !== 'refunded' && order.walletPaymentStatus !== 'not_applicable';
        const commWasCredited = Boolean(order.commissionCredited || txns.has(commId));
        const commPoisha = bdtToPoishaExact(order.commissionAmountBdt);
        const needRev = commWasCredited && commPoisha > 0 && !order.commissionReversed && !txns.has(revId);

        if (!needPrincipal && !needRev && (params.targetStatus === 'failed' || params.targetStatus === 'cancelled')) {
          return { ok: false, statusCode: 409, errorCode: 'ALREADY_FAILED_OR_REFUNDED', messageBn: 'Already refunded' };
        }
        const w = ensureWallet(order.ownerUid);
        if (!needPrincipal && !needRev && order.status === params.targetStatus) {
          return {
            ok: true,
            statusCode: 200,
            duplicateIgnored: Boolean(params.isCallback),
            order: JSON.parse(JSON.stringify(order)),
            refundTxn: null,
            commissionReversalTxn: null,
            walletBalanceAfterBdt: w.availableBalanceBdt,
          };
        }

        const prevBalPoisha = bdtToPoishaExact(w.availableBalanceBdt);
        const refundPoisha = needPrincipal ? bdtToPoishaExact(order.amountBdt) : 0;
        const revPoisha = needRev ? commPoisha : 0;
        const nextBalBdt = poishaToBdtExact(prevBalPoisha + refundPoisha - revPoisha);
        const prevCredPoisha = bdtToPoishaExact(w.totalCreditedEarningsBdt);
        const credRedPoisha = Math.min(prevCredPoisha, revPoisha);
        const overflowRev = revPoisha - credRedPoisha;
        const nextAdjBdt = poishaToBdtExact(bdtToPoishaExact(w.totalAdjustedBdt) + refundPoisha - overflowRev);
        const nextCredBdt = poishaToBdtExact(prevCredPoisha - credRedPoisha);
        const ts = params.statusEvent.createdAt || new Date().toISOString();

        if (refundPoisha > 0 || revPoisha > 0) {
          wallets.set(order.ownerUid, {
            ...w,
            availableBalanceBdt: nextBalBdt,
            totalAdjustedBdt: nextAdjBdt,
            totalCreditedEarningsBdt: nextCredBdt,
            settledProfitBdt: nextCredBdt,
            updatedAt: ts,
          });
        }
        const holdTxn = txns.get(order.walletHoldTxnId || `RCH-HOLD-${order.orderId}`);
        if (holdTxn) txns.set(holdTxn.transactionId, { ...holdTxn, status: 'reversed', updatedAt: ts });

        let refundTxn: WalletTransactionRecord | null = null;
        if (needPrincipal) {
          refundTxn = {
            transactionId: refId,
            resellerUid: order.ownerUid,
            orderId: order.orderId,
            withdrawalRequestId: '',
            type: 'mobile_recharge_refund',
            direction: 'credit',
            amount: poishaToBdtExact(refundPoisha),
            balanceAfterBdt: nextBalBdt,
            currency: 'BDT',
            status: 'completed',
            description: `Refund ${order.orderId}`,
            processedBy: 'mobile_recharge_refund',
            idempotencyKey: `idem_ref_${order.orderId}`,
            createdAt: ts,
            updatedAt: ts,
          };
          txns.set(refId, refundTxn);
        }

        let revTxn: WalletTransactionRecord | null = null;
        if (needRev) {
          revTxn = {
            transactionId: revId,
            resellerUid: order.ownerUid,
            orderId: order.orderId,
            withdrawalRequestId: '',
            type: 'mobile_recharge_commission_reversal',
            direction: 'debit',
            amount: poishaToBdtExact(revPoisha),
            balanceAfterBdt: nextBalBdt,
            currency: 'BDT',
            status: 'completed',
            description: `Commission reversal ${order.orderId}`,
            processedBy: 'mobile_recharge_refund_reversal',
            idempotencyKey: `idem_rev_${order.orderId}`,
            createdAt: ts,
            updatedAt: ts,
          };
          txns.set(revId, revTxn);
        }

        const nextOrder: MobileRechargeOrderRecord = {
          ...order,
          status: params.targetStatus,
          walletPaymentStatus: 'refunded',
          walletRefundTxnId: refId,
          failureOrCancelReason: params.reason,
          ...(commWasCredited
            ? {
                commissionReversed: true,
                commissionStatus: 'reversed' as const,
                commissionReversalTxnId: revId,
                commissionReversedAt: ts,
              }
            : {}),
          updatedAt: ts,
          statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
        };
        orders.set(order.orderId, JSON.parse(JSON.stringify(nextOrder)));
        if (cbKey) callbackEvents.add(cbKey);
        return {
          ok: true,
          statusCode: 200,
          order: JSON.parse(JSON.stringify(nextOrder)),
          refundTxn,
          commissionReversalTxn: revTxn,
          walletBalanceAfterBdt: nextBalBdt,
        };
      });
    },
    async getOrderById(orderId: string) {
      assertReadAllowed('getOrderById');
      const ord = orders.get(orderId);
      return ord ? JSON.parse(JSON.stringify(ord)) : null;
    },
    async listOrdersForReseller(uid: string) {
      assertReadAllowed('listOrdersForReseller');
      return {
        orders: Array.from(orders.values())
          .filter((o) => o.ownerUid === uid)
          .map((o) => JSON.parse(JSON.stringify(o))),
        walletTransactions: Array.from(txns.values())
          .filter((t) => t.resellerUid === uid)
          .map((t) => JSON.parse(JSON.stringify(t))),
      };
    },
    async listAllOrdersForAdmin() {
      assertReadAllowed('listAllOrdersForAdmin');
      return Array.from(orders.values()).map((o) => JSON.parse(JSON.stringify(o)));
    },
    async getSettings() {
      assertReadAllowed('getSettings');
      return savedSettings ? JSON.parse(JSON.stringify(savedSettings)) : null;
    },
    async saveSettings(s: MobileRechargeSettingsRecord) {
      assertWriteAllowed('saveSettings');
      savedSettings = JSON.parse(JSON.stringify(s));
    },
    async getApiMetadata() {
      assertReadAllowed('getApiMetadata');
      return savedMeta ? JSON.parse(JSON.stringify(savedMeta)) : null;
    },
    async saveApiMetadata(m: MobileRechargeApiPublicMetadata) {
      assertWriteAllowed('saveApiMetadata');
      savedMeta = JSON.parse(JSON.stringify(m));
    },
    async listOffers() {
      assertReadAllowed('listOffers');
      return Array.from(offers.values()).map((o) => JSON.parse(JSON.stringify(o)));
    },
    async saveOffer(o: MobileRechargeOfferRecord) {
      assertWriteAllowed('saveOffer');
      offers.set(o.offerId, JSON.parse(JSON.stringify(o)));
    },
    async deleteOffer(offerId: string) {
      assertWriteAllowed('deleteOffer');
      offers.delete(offerId);
    },
    async listAuditLogs() {
      assertReadAllowed('listAuditLogs');
      return auditLogs.map((a) => JSON.parse(JSON.stringify(a)));
    },
    async appendAuditLog(log: MobileRechargeAuditLogRecord) {
      assertWriteAllowed('appendAuditLog');
      auditLogs.unshift(JSON.parse(JSON.stringify(log)));
    },
  };
}

async function fetchJson(baseUrl: string, pathUrl: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${pathUrl}`, init);
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  assert(
    contentType.includes('application/json'),
    `Expected JSON content-type from ${pathUrl} (HTTP ${res.status}), got "${contentType}". Body: ${text.slice(0, 180)}`
  );
  return {
    status: res.status,
    body: JSON.parse(text),
  };
}

function seedTestToken(
  rawToken: string,
  payload: { uid: string; email: string; emailVerified: boolean; disabled?: boolean }
) {
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  verifiedTokenCache.set(tokenHash, {
    uid: payload.uid,
    email: payload.email,
    emailVerified: payload.emailVerified,
    expiresAtSec: Math.floor(Date.now() / 1000) + 300,
    isTestSeeded: true,
    disabled: payload.disabled,
  });
}

async function closeHttpServer(srv: import('http').Server): Promise<void> {
  return new Promise((resolve) => srv.close(() => resolve()));
}

async function runAudit() {
  console.log('======================================================================');
  console.log('  MOBILE RECHARGE FINANCIAL DATA SAFETY & RUNTIME AUDIT SUITE');
  console.log('======================================================================\n');

  const testEncKey = crypto.randomBytes(32);
  const sharedBackend = createSharedAuthoritativeFirestoreSimulator();

  // Seed initial ৳1,000.00 wallet deposit in authoritative Firestore simulator
  const RESELLER_UID = 'reseller-fin-audit-1';
  const RESELLER_TOKEN = 'test-reseller-token-fin-1';
  const ADMIN_UID = 'admin-super-1';
  const ADMIN_EMAIL = 'smhasibur01324@gmail.com';
  const ADMIN_TOKEN = 'test-super-admin-token-1';

  await sharedBackend.creditDeposit(RESELLER_UID, 1000);

  seedTestToken(RESELLER_TOKEN, {
    uid: RESELLER_UID,
    email: 'reseller.audit@example.com',
    emailVerified: true,
  });
  seedTestToken(ADMIN_TOKEN, {
    uid: ADMIN_UID,
    email: ADMIN_EMAIL,
    emailVerified: true,
  });

  // Boot 3 concurrent server instances (Instance A, Instance B, Instance C) with isolated local .aistudio dirs
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-inst-A-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-inst-B-'));
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-inst-C-'));

  const allowedAdminDocs = new Map<string, { uid: string; email: string }>([
    ['secondary-admin-uid', { uid: 'secondary-admin-uid', email: 'secondary.admin@example.com' }],
  ]);

  const srvA = await startServer({
    port: 0,
    skipVite: true,
    rechargeStateDir: dirA,
    rechargeWalletBackend: sharedBackend,
    lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
  });
  const srvB = await startServer({
    port: 0,
    skipVite: true,
    rechargeStateDir: dirB,
    rechargeWalletBackend: sharedBackend,
    lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
  });
  const srvC = await startServer({
    port: 0,
    skipVite: true,
    rechargeStateDir: dirC,
    rechargeWalletBackend: sharedBackend,
    lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
  });

  const portA = (srvA.server.address() as any).port;
  const portB = (srvB.server.address() as any).port;
  const portC = (srvC.server.address() as any).port;
  const urlA = `http://127.0.0.1:${portA}`;
  const urlB = `http://127.0.0.1:${portB}`;
  const urlC = `http://127.0.0.1:${portC}`;

  try {
    // ------------------------------------------------------------------------
    // AUDIT 1: Local Snapshot Safety (.aistudio/mobile-recharge-state.json & secrets.enc.json)
    // ------------------------------------------------------------------------
    console.log('▶ [AUDIT 1] Local Snapshot Safety & Non-Authoritative Financial Policy...');

    const saveApiRes = await fetchJson(urlA, '/api/admin/mobile-recharge/api-config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({
        providerName: 'TestTelecomGateway',
        baseUrl: 'https://api.example-telecom.bd',
        endpointPath: '/v1/recharge',
        apiVersion: 'v1',
        mode: 'sandbox',
        authType: 'header_key',
        authHeaderName: 'X-API-Key',
        enabled: false,
        apiKey: 'SUPER_SECRET_API_KEY_998877',
        apiSecret: 'SUPER_SECRET_API_SECRET_112233',
        username: 'alfatiha_merchant',
      }),
    });
    assert.strictEqual(saveApiRes.status, 200);
    assert.strictEqual(saveApiRes.body.ok, true);

    const stateFileA = path.join(dirA, 'mobile-recharge-state.json');
    const secretsFileA = path.join(dirA, 'mobile-recharge-secrets.enc.json');
    assert(fs.existsSync(stateFileA), 'mobile-recharge-state.json must exist on disk');
    assert(fs.existsSync(secretsFileA), 'mobile-recharge-secrets.enc.json must exist on disk');

    // Verify 0o600 permissions
    const stateMode = fs.statSync(stateFileA).mode & 0o777;
    const secretsMode = fs.statSync(secretsFileA).mode & 0o777;
    assert.strictEqual(stateMode, 0o600, 'mobile-recharge-state.json must have 0o600 permissions');
    assert.strictEqual(secretsMode, 0o600, 'mobile-recharge-secrets.enc.json must have 0o600 permissions');

    // Verify secrets are AES-256-GCM encrypted and plaintext never appears on disk
    const rawSecretsText = fs.readFileSync(secretsFileA, 'utf8');
    assert(!rawSecretsText.includes('SUPER_SECRET_API_KEY_998877'), 'Plaintext API key must never appear in secrets.enc.json');
    assert(!rawSecretsText.includes('SUPER_SECRET_API_SECRET_112233'), 'Plaintext API secret must never appear in secrets.enc.json');
    const parsedSecrets = JSON.parse(rawSecretsText);
    assert.strictEqual(parsedSecrets.encryptionAlgorithm, 'aes-256-gcm');
    assert(parsedSecrets.ivHex && parsedSecrets.authTagHex && parsedSecrets.ciphertextHex);

    // Verify state.json policy and stripped wallets/walletTransactions
    const rawStateText = fs.readFileSync(stateFileA, 'utf8');
    assert(!rawStateText.includes('SUPER_SECRET_API_KEY_998877'), 'Plaintext API key must never appear in state.json');
    const parsedState = JSON.parse(rawStateText);
    assert.strictEqual(parsedState._snapshotPolicy, 'NON_AUTHORITATIVE_DISPLAY_CACHE_ONLY');
    assert.deepStrictEqual(parsedState.wallets, {}, 'Local snapshot must NEVER persist authoritative wallet balances');
    assert.deepStrictEqual(parsedState.walletTransactions, {}, 'Local snapshot must NEVER persist authoritative wallet ledger transactions');

    // Verify poisoning local state.json with a fake ৳999,999 wallet balance is ignored
    const poisonedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-poison-'));
    const poisonedStateFile = path.join(poisonedDir, 'mobile-recharge-state.json');
    fs.writeFileSync(
      poisonedStateFile,
      JSON.stringify({
        ...parsedState,
        wallets: {
          'broke-reseller-uid': {
            resellerUid: 'broke-reseller-uid',
            ownerUid: 'broke-reseller-uid',
            hasWalletDocument: true,
            availableBalanceBdt: 999999,
            pendingProfitBdt: 0,
            settledProfitBdt: 0,
            totalCreditedEarningsBdt: 0,
            reservedWithdrawalBdt: 0,
            totalWithdrawnBdt: 0,
            totalAdjustedBdt: 0,
            totalDepositsBdt: 999999,
            currency: 'BDT',
            updatedAt: new Date().toISOString(),
          },
        },
      }),
      'utf8'
    );
    const engineWithPoisonedDisk = new MobileRechargeEngine({
      stateFilePath: poisonedStateFile,
      secretsFilePath: path.join(poisonedDir, 'secrets.enc.json'),
      getEncryptionKey: () => testEncKey,
      walletBackend: sharedBackend,
    });
    const brokeOrderAttempt = await engineWithPoisonedDisk.placeOrder({
      ownerUid: 'broke-reseller-uid',
      ownerName: 'Broke User',
      ownerEmail: 'broke@example.com',
      operatorId: 'gp',
      mobileNumber: '01711223344',
      rechargeType: 'prepaid',
      amountBdt: 50,
      idempotencyKey: 'poison-test-idem-1',
    });
    assert.strictEqual(brokeOrderAttempt.ok, false, 'Poisoned local snapshot wallet balance must NEVER authorize a recharge');
    assert.strictEqual(brokeOrderAttempt.errorCode, 'INSUFFICIENT_WALLET_BALANCE');
    fs.rmSync(poisonedDir, { recursive: true, force: true });

    console.log('  [PASS] Local Snapshot Safety & Non-Authoritative Policy verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 1: Firestore Read Quota Error (429 RESOURCE_EXHAUSTED)
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 1] Firestore Read Quota Error (429 RESOURCE_EXHAUSTED)...');

    const liveOverviewBeforeQuota = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    assert.strictEqual(liveOverviewBeforeQuota.status, 200);
    assert.strictEqual(liveOverviewBeforeQuota.body.dataSource, 'live_firestore');
    assert.strictEqual(liveOverviewBeforeQuota.body.isStaleSnapshot, false);
    assert.strictEqual(liveOverviewBeforeQuota.body.firestoreStatus, 'connected');
    assert(liveOverviewBeforeQuota.body.lastSyncedAt, 'lastSyncedAt must be populated on live Firestore sync');

    // Inject 429 RESOURCE_EXHAUSTED on Firestore reads
    sharedBackend.faults.readQuotaError = true;

    const quotaOverview = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    assert.strictEqual(quotaOverview.status, 200);
    assert.strictEqual(quotaOverview.body.ok, true);
    assert.strictEqual(quotaOverview.body.dataSource, 'cached_snapshot', 'Must explicitly identify as cached_snapshot');
    assert.strictEqual(quotaOverview.body.isStaleSnapshot, true, 'Must explicitly mark isStaleSnapshot: true');
    assert.strictEqual(quotaOverview.body.firestoreStatus, 'quota_exceeded', 'Must report quota_exceeded');
    assert(quotaOverview.body.firestoreWarningBn.includes('429 RESOURCE_EXHAUSTED'), 'Must include Bangla 429 warning');

    const orderDuringReadQuota = await fetchJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESELLER_TOKEN}`,
      },
      body: JSON.stringify({
        operatorId: 'gp',
        mobileNumber: '01712345678',
        rechargeType: 'prepaid',
        amountBdt: 100,
        idempotencyKey: 'quota-read-block-1',
      }),
    });
    assert.strictEqual(orderDuringReadQuota.status, 429, 'Order placement during Firestore Read Quota Error must return HTTP 429');
    assert.strictEqual(orderDuringReadQuota.body.ok, false);
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 1000, 'Wallet balance must remain ৳1000.00');

    sharedBackend.faults.readQuotaError = false;
    console.log('  [PASS] Scenario 1 (Firestore Read Quota Error 429 Fail-Closed + Stale Badge) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 2: Firestore Write Failure
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 2] Firestore Write Failure (Fail-Closed Protection)...');
    sharedBackend.faults.writeFailureError = true;

    const orderDuringWriteFailure = await fetchJson(urlA, '/api/mobile-recharge/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESELLER_TOKEN}`,
      },
      body: JSON.stringify({
        operatorId: 'robi',
        mobileNumber: '01812345678',
        rechargeType: 'prepaid',
        amountBdt: 150,
        idempotencyKey: 'write-fail-block-1',
      }),
    });
    assert.strictEqual(orderDuringWriteFailure.body.ok, false, 'Order placement must fail-closed when Firestore write fails');
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 1000, 'Wallet must not be debited on write failure');

    // Verify RestTokenRechargeBackend.updateAutomaticDispatchOutcome does NOT return { ok: true } on failure
    const restBackend = new RestTokenRechargeBackend({
      idToken: 'fake-invalid-jwt-token',
      projectId: 'imagined-garden-1ggh3',
      databaseId: 'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f',
    });
    let restUpdateThrew = false;
    try {
      await restBackend.updateAutomaticDispatchOutcome({
        orderId: 'RCH-NONEXISTENT',
        status: 'completed',
        providerTransactionId: 'PRV-123',
        providerResponseStatus: '200',
        providerResponseMessage: 'OK',
        providerResponseVerified: true,
        updatedAt: new Date().toISOString(),
        statusEvent: {
          eventId: 'ev-1',
          status: 'completed',
          note: 'test',
          actorUid: 'sys',
          actorEmail: 'sys',
          actorRole: 'system',
          createdAt: new Date().toISOString(),
        },
      });
    } catch {
      restUpdateThrew = true;
    }
    assert.strictEqual(restUpdateThrew, true, 'RestTokenRechargeBackend.updateAutomaticDispatchOutcome must throw on failure');

    sharedBackend.faults.writeFailureError = false;
    console.log('  [PASS] Scenario 2 (Firestore Write Failure Fail-Closed) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 4 & 5: Multiple Instances (A, B, C) & Duplicate Recharge Request Idempotency
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 4 & 5] Multiple Instances (A, B, C) & Cross-Instance Duplicate Request Idempotency...');

    const sharedIdemKey = 'multi-instance-idem-200bdt';
    const [dupResA, dupResB] = await Promise.all([
      fetchJson(urlA, '/api/mobile-recharge/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${RESELLER_TOKEN}`,
        },
        body: JSON.stringify({
          operatorId: 'gp',
          mobileNumber: '01712345678',
          rechargeType: 'prepaid',
          amountBdt: 200,
          idempotencyKey: sharedIdemKey,
        }),
      }),
      fetchJson(urlB, '/api/mobile-recharge/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${RESELLER_TOKEN}`,
        },
        body: JSON.stringify({
          operatorId: 'gp',
          mobileNumber: '01712345678',
          rechargeType: 'prepaid',
          amountBdt: 200,
          idempotencyKey: sharedIdemKey,
        }),
      }),
    ]);

    assert(dupResA.body.ok && dupResB.body.ok, 'Both idempotent requests must succeed without double-debit');
    assert.strictEqual(
      dupResA.body.order.orderId,
      dupResB.body.order.orderId,
      'Deterministic orderId must match across Instance A and Instance B'
    );
    const createdCount = [dupResA, dupResB].filter((r) => r.status === 201 && !r.body.deduplicated).length;
    const dedupCount = [dupResA, dupResB].filter((r) => r.status === 200 && r.body.deduplicated).length;
    assert.strictEqual(createdCount, 1, 'Exactly 1 request must create the order (HTTP 201)');
    assert.strictEqual(dedupCount, 1, 'Exactly 1 request must be deduplicated (HTTP 200)');

    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 800, 'Wallet must be debited once (৳800 remaining)');

    const conflictResC = await fetchJson(urlC, '/api/mobile-recharge/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESELLER_TOKEN}`,
      },
      body: JSON.stringify({
        operatorId: 'gp',
        mobileNumber: '01712345678',
        rechargeType: 'prepaid',
        amountBdt: 500,
        idempotencyKey: sharedIdemKey,
      }),
    });
    assert.strictEqual(conflictResC.status, 409, 'Conflicting payload with same idempotencyKey on Instance C must return 409');
    assert.strictEqual(conflictResC.body.errorCode, 'IDEMPOTENCY_CONFLICT');

    const overviewOnC = await fetchJson(urlC, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    assert.strictEqual(overviewOnC.status, 200);
    assert.strictEqual(overviewOnC.body.dataSource, 'live_firestore');
    const orderOnC = overviewOnC.body.orders.find((o: any) => o.orderId === dupResA.body.order.orderId);
    assert(orderOnC, 'Instance C must see the order created on Instance A via authoritative Firestore');
    assert.strictEqual(orderOnC.status, 'pending');
    assert.strictEqual(orderOnC.walletPaymentStatus, 'reserved');

    console.log('  [PASS] Scenarios 4 & 5 (Multi-Instance Consistency & Cross-Instance Idempotency) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 6: Failed Wallet Hold (Atomic Rollback)
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 6] Failed Wallet Hold (Atomic Rollback)...');
    sharedBackend.faults.holdCommitAbort = true;

    const failedHoldRes = await fetchJson(urlB, '/api/mobile-recharge/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESELLER_TOKEN}`,
      },
      body: JSON.stringify({
        operatorId: 'banglalink',
        mobileNumber: '01912345678',
        rechargeType: 'prepaid',
        amountBdt: 100,
        idempotencyKey: 'hold-abort-test-1',
      }),
    });
    assert.strictEqual(failedHoldRes.body.ok, false, 'Aborted wallet hold transaction must return ok: false');
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 800, 'Wallet balance must remain ৳800.00 after aborted hold');
    assert.strictEqual(sharedBackend.getTxnsForUser(RESELLER_UID).length, 1, 'No extra hold ledger entry may be created on abort');

    sharedBackend.faults.holdCommitAbort = false;
    console.log('  [PASS] Scenario 6 (Failed Wallet Hold Rollback) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 7: Failed Refund (Atomic Rollback)
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 7] Failed Refund (Atomic Rollback)...');
    const targetOrderId = dupResA.body.order.orderId;
    sharedBackend.faults.refundCommitAbort = true;

    const failedRefundRes = await fetchJson(
      urlB,
      '/api/admin/mobile-recharge/orders/reconcile',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ADMIN_TOKEN}`,
        },
        body: JSON.stringify({
          orderId: targetOrderId,
          status: 'failed',
          adminNote: 'Operator number unreachable',
        }),
      }
    );
    assert.strictEqual(failedRefundRes.body.ok, false, 'Failed refund transaction must return ok: false');
    const orderAfterFailedRefund = sharedBackend.getOrderRaw(targetOrderId)!;
    assert.strictEqual(orderAfterFailedRefund.status, 'pending', 'Order status must remain pending when refund transaction fails');
    assert.strictEqual(orderAfterFailedRefund.walletPaymentStatus, 'reserved', 'Wallet payment status must remain reserved');
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 800, 'Wallet balance must remain ৳800.00');

    sharedBackend.faults.refundCommitAbort = false;
    console.log('  [PASS] Scenario 7 (Failed Refund Rollback) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 8: Failed Commission Credit & Firestore Quota Recovery
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 8] Failed Commission Credit & Automatic Quota Recovery...');
    sharedBackend.faults.finalizeCommissionAbort = true;

    const failedFinalizeRes = await fetchJson(
      urlC,
      '/api/admin/mobile-recharge/orders/reconcile',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ADMIN_TOKEN}`,
        },
        body: JSON.stringify({
          orderId: targetOrderId,
          status: 'completed',
          providerTransactionId: 'MANUAL-GP-778899',
          adminNote: 'Recharged manually from GP retailer SIM',
        }),
      }
    );
    assert.strictEqual(failedFinalizeRes.status, 429, 'Quota failure during finalizeAndCreditCommission must return HTTP 429');
    assert.strictEqual(failedFinalizeRes.body.ok, false);

    const orderAfterFailedFinalize = sharedBackend.getOrderRaw(targetOrderId)!;
    assert.strictEqual(
      orderAfterFailedFinalize.status,
      'pending',
      'Order MUST NEVER be marked completed when commission/finalize transaction fails'
    );
    assert.strictEqual(orderAfterFailedFinalize.commissionCredited, false, 'Commission must NOT be marked credited');
    assert.strictEqual(orderAfterFailedFinalize.walletPaymentStatus, 'reserved', 'Hold must remain reserved');
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 800, 'Wallet balance must remain ৳800.00');

    // Quota Recovers! Retry completion on Instance C:
    sharedBackend.faults.finalizeCommissionAbort = false;

    const recoveredFinalizeRes = await fetchJson(
      urlC,
      '/api/admin/mobile-recharge/orders/reconcile',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ADMIN_TOKEN}`,
        },
        body: JSON.stringify({
          orderId: targetOrderId,
          status: 'completed',
          providerTransactionId: 'MANUAL-GP-778899',
          adminNote: 'Recharged manually after Firestore quota recovery',
        }),
      }
    );
    assert.strictEqual(recoveredFinalizeRes.status, 200);
    assert.strictEqual(recoveredFinalizeRes.body.ok, true);
    assert.strictEqual(recoveredFinalizeRes.body.order.status, 'completed');
    assert.strictEqual(recoveredFinalizeRes.body.order.walletPaymentStatus, 'finalized');
    assert.strictEqual(recoveredFinalizeRes.body.order.commissionCredited, true);
    assert.strictEqual(recoveredFinalizeRes.body.order.commissionAmountBdt, 4);

    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 804);

    // Duplicate completion attempt on Instance A must be idempotent and NOT credit 2% commission a second time
    const dupCompleteOnA = await fetchJson(
      urlA,
      '/api/admin/mobile-recharge/orders/reconcile',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ADMIN_TOKEN}`,
        },
        body: JSON.stringify({
          orderId: targetOrderId,
          status: 'completed',
          providerTransactionId: 'MANUAL-GP-778899',
          adminNote: 'Duplicate click on Instance A',
        }),
      }
    );
    assert.strictEqual(dupCompleteOnA.status, 200);
    assert.strictEqual(sharedBackend.getWalletRaw(RESELLER_UID).availableBalanceBdt, 804, 'Commission must never be credited twice');

    console.log('  [PASS] Scenario 8 (Failed Commission Rollback + Automatic Quota Recovery) verified.\n');

    // ------------------------------------------------------------------------
    // SCENARIO 3: Cloud Run Restart (Cold Instance Boot with Empty Local Disk)
    // ------------------------------------------------------------------------
    console.log('▶ [SCENARIO 3] Cloud Run Restart (Cold Instance Boot with Empty Local Disk)...');
    const coldDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-cold-restart-'));
    const srvCold = await startServer({
      port: 0,
      skipVite: true,
      rechargeStateDir: coldDir,
      rechargeWalletBackend: sharedBackend,
    });
    const portCold = (srvCold.server.address() as any).port;
    const urlCold = `http://127.0.0.1:${portCold}`;

    try {
      const coldOverview = await fetchJson(urlCold, '/api/admin/mobile-recharge/overview', {
        headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      assert.strictEqual(coldOverview.status, 200);
      assert.strictEqual(coldOverview.body.dataSource, 'live_firestore');
      assert.strictEqual(coldOverview.body.isStaleSnapshot, false);
      assert.strictEqual(coldOverview.body.orders.length, 1);
      assert.strictEqual(coldOverview.body.orders[0].orderId, targetOrderId);
      assert.strictEqual(coldOverview.body.orders[0].status, 'completed');
      assert.strictEqual(coldOverview.body.orders[0].commissionCredited, true);

      const coldResellerOrders = await fetchJson(urlCold, '/api/mobile-recharge/orders/my', {
        headers: { Authorization: `Bearer ${RESELLER_TOKEN}` },
      });
      assert.strictEqual(coldResellerOrders.status, 200);
      assert.strictEqual(coldResellerOrders.body.orders.length, 1);
      assert.strictEqual(coldResellerOrders.body.orders[0].orderId, targetOrderId);
    } finally {
      await closeHttpServer(srvCold.server);
      fs.rmSync(coldDir, { recursive: true, force: true });
    }
    console.log('  [PASS] Scenario 3 (Cloud Run Cold Instance Restart Consistency) verified.\n');

    // ------------------------------------------------------------------------
    // AUDIT 4: Authentication Security (Token Revocation & Admin Demotion)
    // ------------------------------------------------------------------------
    console.log('▶ [AUDIT 4] Authentication Security (Token Cache Revocation & Live Admin Demotion)...');
    const SECONDARY_ADMIN_TOKEN = 'test-secondary-admin-token';
    seedTestToken(SECONDARY_ADMIN_TOKEN, {
      uid: 'secondary-admin-uid',
      email: 'secondary.admin@example.com',
      emailVerified: true,
    });

    const secAdminAllowed = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${SECONDARY_ADMIN_TOKEN}` },
    });
    assert.strictEqual(secAdminAllowed.status, 200);
    assert.strictEqual(secAdminAllowed.body.isSuperAdmin, false);

    // Demote secondary admin from /admins/{uid} while token is still in verifiedTokenCache
    allowedAdminDocs.delete('secondary-admin-uid');
    const secAdminDemoted = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${SECONDARY_ADMIN_TOKEN}` },
    });
    assert.strictEqual(
      secAdminDemoted.status,
      403,
      'Demoted admin must be immediately rejected (HTTP 403) even while token is in verifiedTokenCache'
    );

    // Disable account while token is in verifiedTokenCache
    seedTestToken(SECONDARY_ADMIN_TOKEN, {
      uid: 'secondary-admin-uid',
      email: 'secondary.admin@example.com',
      emailVerified: true,
      disabled: true,
    });
    const disabledAttempt = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${SECONDARY_ADMIN_TOKEN}` },
    });
    assert.strictEqual(disabledAttempt.status, 401, 'Disabled account token must return HTTP 401 and be evicted');

    // Revoke token altogether
    invalidateTokenCache();
    const afterRevoke = await fetchJson(urlA, '/api/admin/mobile-recharge/overview', {
      headers: { Authorization: `Bearer ${SECONDARY_ADMIN_TOKEN}` },
    });
    assert.strictEqual(afterRevoke.status, 401, 'Cleared/revoked token must return HTTP 401');

    console.log('  [PASS] Audit 4 (Live Admin Demotion, Account Disablement & Token Revocation Protection) verified.\n');

    console.log('======================================================================');
    console.log('  ALL 8 RUNTIME SCENARIOS & FINANCIAL SAFETY AUDITS PASSED 100%');
    console.log('======================================================================');
  } finally {
    invalidateTokenCache();
    await closeHttpServer(srvA.server);
    await closeHttpServer(srvB.server);
    await closeHttpServer(srvC.server);
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
    fs.rmSync(dirC, { recursive: true, force: true });
  }
}

runAudit().catch((err) => {
  console.error('FINANCIAL SAFETY AUDIT FAILED:', err);
  process.exit(1);
});

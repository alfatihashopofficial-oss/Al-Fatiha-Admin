import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HOMEPAGE_SHORTCUTS } from '../src/components/home/HomepageShortcutsGrid.js';
import { KNOWN_ROUTES, ROUTE_PAGE_TITLES } from '../src/services/router.js';
import {
  MOBILE_RECHARGE_UNAVAILABLE_EN,
  MobileRechargeEngine,
  RechargeFinalizeTransactionParams,
  RechargeProviderAdapter,
  RechargeRefundTransactionParams,
  RechargeReserveTransactionParams,
  RechargeWalletBackend,
  RechargeWalletSnapshot,
  bdtToPoishaExact,
  buildProviderAuthHeaders,
  computeCallbackHmacSignature,
  isValidBangladeshMobileNumber,
  normalizeBangladeshMobileNumber,
  poishaToBdtExact,
} from '../src/server/mobileRechargeEngine.js';
import { resolveServerAdminAuthorization } from '../server.js';
import {
  MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN,
  UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
  detectOperatorFromBdMobile,
  formatExactRechargeBdt,
} from '../src/services/mobileRechargeService.js';
import type {
  MobileRechargeApiPublicMetadata,
  MobileRechargeAuditLogRecord,
  MobileRechargeOfferRecord,
  MobileRechargeOrderRecord,
  MobileRechargeOrderStatus,
  MobileRechargeOrderStatusEvent,
  MobileRechargeSettingsRecord,
  WalletTransactionRecord,
} from '../src/types/commerce.js';

function createInMemoryTransactionalTestBackend(): RechargeWalletBackend & {
  creditTestDeposit: (uid: string, amountBdt: number, description?: string) => Promise<void>;
  getWalletSync: (uid: string) => RechargeWalletSnapshot;
  getOrdersForResellerSync: (uid: string) => MobileRechargeOrderRecord[];
  getWalletTransactionsForResellerSync: (uid: string) => WalletTransactionRecord[];
  getOrderByIdSync: (orderId: string) => MobileRechargeOrderRecord | null;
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

  function runTx<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = txChain.then(() => fn());
    txChain = next.catch(() => {});
    return next;
  }

  function ensureWallet(uid: string): RechargeWalletSnapshot {
    const existing = wallets.get(uid);
    if (existing) return existing;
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
    isAuthoritativeFirestore: false,
    async getUserAccountStatus(uid: string) {
      return { exists: true, accountStatus: 'active', name: `Reseller ${uid}`, email: `${uid}@example.com` };
    },
    async getWallet(uid: string) {
      return { ...ensureWallet(uid) };
    },
    async reserveForOrder(params: RechargeReserveTransactionParams) {
      return runTx(() => {
        const key = `${params.uid}:${params.order.idempotencyKey}`;
        const existingIdem = idempotency.get(key);
        if (existingIdem) {
          if (existingIdem.fingerprint !== params.requestFingerprint) {
            return {
              ok: false,
              statusCode: 409,
              errorCode: 'IDEMPOTENCY_CONFLICT',
              messageBn: 'Idempotency key conflict.',
            };
          }
          const ord = orders.get(existingIdem.orderId);
          const h = ord ? txns.get(`RCH-HOLD-${ord.orderId}`) ?? null : null;
          return {
            ok: true,
            statusCode: 200,
            deduplicated: true,
            existingOrder: ord ? { ...ord } : undefined,
            existingHoldTxn: h ? { ...h } : null,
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
        txns.set(persistedHold.transactionId, persistedHold);
        orders.set(persistedOrder.orderId, persistedOrder);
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
        orders.set(params.orderId, next);
        return { ok: true, order: { ...next } };
      });
    },
    async finalizeAndCreditCommission(params: RechargeFinalizeTransactionParams) {
      return runTx(() => {
        const order = orders.get(params.orderId);
        if (!order) {
          return { ok: false, statusCode: 404, errorCode: 'ORDER_NOT_FOUND', messageBn: 'Order not found' };
        }
        const cbKey = params.callbackReplayKey
          ? `${params.orderId}|${params.providerTransactionId || ''}|${params.targetStatus}`
          : '';
        if (cbKey && callbackEvents.has(cbKey)) {
          return { ok: true, statusCode: 200, duplicateIgnored: true, order: { ...order }, finalizeTxn: null, commissionTxn: null };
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
          return { ok: false, statusCode: 403, errorCode: 'UNVERIFIED_PROVIDER_CONFIRMATION', messageBn: 'Unverified automatic confirmation' };
        }
        const finId = `RCH-FIN-${order.orderId}`;
        const commId = `WTX-RCH-${order.orderId}`;
        const alreadyComp = order.status === 'completed' || order.status === 'successful';
        if ((alreadyComp || order.commissionCredited) && txns.has(finId)) {
          if (params.isCallback) {
            return { ok: true, statusCode: 200, duplicateIgnored: true, order: { ...order }, finalizeTxn: null, commissionTxn: null };
          }
          return { ok: false, statusCode: 409, errorCode: 'ALREADY_COMPLETED', messageBn: 'Already completed' };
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
        orders.set(order.orderId, nextOrder);
        if (cbKey) callbackEvents.add(cbKey);
        return {
          ok: true,
          statusCode: 200,
          order: nextOrder,
          finalizeTxn: finTxn,
          commissionTxn: commTxn,
          walletBalanceAfterBdt: nextBalBdt,
        };
      });
    },
    async refundHeldOrder(params: RechargeRefundTransactionParams) {
      return runTx(() => {
        const order = orders.get(params.orderId);
        if (!order) {
          return { ok: false, statusCode: 404, errorCode: 'ORDER_NOT_FOUND', messageBn: 'Order not found' };
        }
        const cbKey = params.callbackReplayKey
          ? `${params.orderId}|${params.providerTransactionId || ''}|${params.targetStatus}`
          : '';
        if (cbKey && callbackEvents.has(cbKey)) {
          return { ok: true, statusCode: 200, duplicateIgnored: true, order: { ...order }, refundTxn: null, commissionReversalTxn: null };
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
        const needPrincipal = !txns.has(refId) && order.walletPaymentStatus !== 'refunded' && order.walletPaymentStatus !== 'not_applicable';
        const commWasCredited = Boolean(order.commissionCredited || txns.has(commId));
        const commPoisha = bdtToPoishaExact(order.commissionAmountBdt);
        const needRev = commWasCredited && commPoisha > 0 && !order.commissionReversed && !txns.has(revId);

        if (!needPrincipal && !needRev && (params.targetStatus === 'failed' || params.targetStatus === 'cancelled')) {
          return { ok: false, statusCode: 409, errorCode: 'ALREADY_FAILED_OR_REFUNDED', messageBn: 'Already refunded' };
        }
        const w = ensureWallet(order.ownerUid);
        if (!needPrincipal && !needRev && order.status === params.targetStatus) {
          return { ok: true, statusCode: 200, duplicateIgnored: Boolean(params.isCallback), order: { ...order }, refundTxn: null, commissionReversalTxn: null, walletBalanceAfterBdt: w.availableBalanceBdt };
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
            ? { commissionReversed: true, commissionStatus: 'reversed' as const, commissionReversalTxnId: revId, commissionReversedAt: ts }
            : {}),
          updatedAt: ts,
          statusHistory: [...(order.statusHistory || []), params.statusEvent].slice(-40),
        };
        orders.set(order.orderId, nextOrder);
        if (cbKey) callbackEvents.add(cbKey);
        return {
          ok: true,
          statusCode: 200,
          order: nextOrder,
          refundTxn,
          commissionReversalTxn: revTxn,
          walletBalanceAfterBdt: nextBalBdt,
        };
      });
    },
    async getOrderById(orderId: string) {
      return orders.get(orderId) ?? null;
    },
    async listOrdersForReseller(uid: string) {
      return {
        orders: Array.from(orders.values()).filter((o) => o.ownerUid === uid),
        walletTransactions: Array.from(txns.values()).filter((t) => t.resellerUid === uid),
      };
    },
    async listAllOrdersForAdmin() {
      return Array.from(orders.values());
    },
    async getSettings() {
      return savedSettings;
    },
    async saveSettings(s: MobileRechargeSettingsRecord) {
      savedSettings = { ...s };
    },
    async getApiMetadata() {
      return savedMeta;
    },
    async saveApiMetadata(m: MobileRechargeApiPublicMetadata) {
      savedMeta = { ...m };
    },
    async listOffers() {
      return Array.from(offers.values());
    },
    async saveOffer(o: MobileRechargeOfferRecord) {
      offers.set(o.offerId, { ...o });
    },
    async deleteOffer(offerId: string) {
      offers.delete(offerId);
    },
    async listAuditLogs() {
      return [...auditLogs];
    },
    async appendAuditLog(log: MobileRechargeAuditLogRecord) {
      auditLogs.unshift(log);
    },
    async creditTestDeposit(uid: string, amountBdt: number, description = 'Test deposit') {
      return runTx(() => {
        const w = ensureWallet(uid);
        const amtPoisha = bdtToPoishaExact(amountBdt);
        const nextBal = poishaToBdtExact(bdtToPoishaExact(w.availableBalanceBdt) + amtPoisha);
        const ts = new Date().toISOString();
        wallets.set(uid, {
          ...w,
          hasWalletDocument: true,
          availableBalanceBdt: nextBal,
          totalDepositsBdt: poishaToBdtExact(bdtToPoishaExact(w.totalDepositsBdt ?? 0) + amtPoisha),
          updatedAt: ts,
        });
        const txnId = `DEP-TEST-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        txns.set(txnId, {
          transactionId: txnId,
          resellerUid: uid,
          orderId: '',
          withdrawalRequestId: '',
          type: 'wallet_deposit_credit',
          direction: 'credit',
          amount: poishaToBdtExact(amtPoisha),
          balanceAfterBdt: nextBal,
          currency: 'BDT',
          status: 'completed',
          description,
          processedBy: 'test_deposit',
          idempotencyKey: `idem_${txnId}`,
          createdAt: ts,
          updatedAt: ts,
        });
      });
    },
    getWalletSync(uid: string) {
      return { ...ensureWallet(uid) };
    },
    getOrdersForResellerSync(uid: string) {
      return Array.from(orders.values()).filter((o) => o.ownerUid === uid);
    },
    getWalletTransactionsForResellerSync(uid: string) {
      return Array.from(txns.values()).filter((t) => t.resellerUid === uid);
    },
    getOrderByIdSync(orderId: string) {
      return orders.get(orderId) ?? null;
    },
  };
}

console.log('======================================================================');
console.log('  PHASE 2 — DUAL-MODE MOBILE RECHARGE VERIFICATION SUITE');
console.log('======================================================================\n');

async function fetchJson(urlPath: string, init: RequestInit = {}) {
  const res = await fetch(`http://localhost:3000${urlPath}`, init);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

// ----------------------------------------------------------------------------
// TEST 1: Existing Shortcut #10, Route Mapping & Phase 1 Preservation
// ----------------------------------------------------------------------------
console.log('▶ [TEST 1] Verifying Shortcut #10 ("Mobile Recharge") & Existing Feature Preservation...');
assert.strictEqual(HOMEPAGE_SHORTCUTS.length, 18, 'Homepage shortcuts count must remain 18');
const shortcut10 = HOMEPAGE_SHORTCUTS.find((s) => s.index === 10);
assert(shortcut10, 'Shortcut #10 must exist');
assert.strictEqual(shortcut10.titleBn, 'Mobile Recharge', 'Shortcut #10 exact name must remain Mobile Recharge');
assert.strictEqual(shortcut10.route, '/services/mobile-recharge', 'Shortcut #10 route must be /services/mobile-recharge');
assert(KNOWN_ROUTES.includes('/services/mobile-recharge'), '/services/mobile-recharge must be a KnownRoutePath');
assert.strictEqual(
  ROUTE_PAGE_TITLES['/services/mobile-recharge'],
  'Mobile Recharge — Al Fatiha Dropshipping Platform'
);

const appTsx = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
assert(
  appTsx.includes("case '/services/mobile-recharge':") && appTsx.includes('<MobileRechargeView'),
  '/services/mobile-recharge must render MobileRechargeView'
);
assert(
  appTsx.includes("case '/services/franchising':") && appTsx.includes('<FranchisingView'),
  'Phase 1 Franchising route must remain intact'
);

const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
assert(rulesSrc.includes("'mobile_recharge_commission_credit'"), 'firestore.rules must permit mobile_recharge_commission_credit');
assert(rulesSrc.includes("'mobile_recharge_commission_reversal'"), 'firestore.rules must permit mobile_recharge_commission_reversal');
assert(rulesSrc.includes('match /mobileRechargeSettings/{configId}'), 'firestore.rules must define mobileRechargeSettings');
assert(rulesSrc.includes('match /mobileRechargeApiConfig/{configId}'), 'firestore.rules must define mobileRechargeApiConfig');
assert(rulesSrc.includes('match /mobileRechargeOrders/{orderId}'), 'firestore.rules must define mobileRechargeOrders');
console.log('  [PASS] Shortcut #10, Phase 1 Franchising, and Firestore rules preserved & extended cleanly.\n');

// ----------------------------------------------------------------------------
// TEST 2: Acceptance Tests 1–7 (Manual Recharge Active Immediately Without API)
// ----------------------------------------------------------------------------
console.log('▶ [TEST 2] Acceptance Tests 1–7: Manual Recharge (No API), Pending Queue, Admin Completion & 2% Wallet Credit...');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-rch-dual-'));
const testKey = crypto.createHash('sha256').update('test-phase2-encryption-key').digest();

let mockAdapterBehavior: 'processing' | 'successful' | 'failed' = 'processing';
const mockAdapter: RechargeProviderAdapter = {
  adapterId: 'unit_test_mock_adapter',
  async testConnection() {
    return { ok: true, connectionStatus: 'connected', message: 'Mock test gateway reachable', httpStatus: 200 };
  },
  async submitRecharge({ order }) {
    if (mockAdapterBehavior === 'failed') {
      return {
        accepted: false,
        providerVerified: false,
        status: 'failed',
        providerTransactionId: '',
        providerResponseStatus: 'FAILED',
        providerResponseMessage: 'Simulated operator busy failure',
      };
    }
    if (mockAdapterBehavior === 'successful') {
      return {
        accepted: true,
        providerVerified: true,
        status: 'successful',
        providerTransactionId: `PRV-${order.orderId}`,
        providerResponseStatus: 'SUCCESSFUL',
        providerResponseMessage: 'Simulated instant confirmation',
      };
    }
    return {
      accepted: true,
      providerVerified: false,
      status: 'processing',
      providerTransactionId: `PRV-PROC-${order.orderId}`,
      providerResponseStatus: 'PROCESSING',
      providerResponseMessage: 'Queued at provider awaiting callback',
    };
  },
};

const backend2 = createInMemoryTransactionalTestBackend();
const engine = new MobileRechargeEngine({
  stateFilePath: path.join(tmpDir, 'state.json'),
  secretsFilePath: path.join(tmpDir, 'secrets.enc.json'),
  getEncryptionKey: () => testKey,
  walletBackend: backend2,
  providerAdapter: mockAdapter,
});

// Verify fail-closed when no walletBackend is attached and invalid/missing idempotencyKey rejection
const failClosedEngine = new MobileRechargeEngine({
  stateFilePath: path.join(tmpDir, 'failclosed.json'),
  secretsFilePath: path.join(tmpDir, 'failclosed.enc.json'),
  getEncryptionKey: () => testKey,
});
const noBackendAttempt = await failClosedEngine.placeOrder({
  ownerUid: 'reseller-fc',
  ownerName: 'FC',
  ownerEmail: 'fc@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 100,
  idempotencyKey: 'idem_failclosed_12345',
});
assert.strictEqual(noBackendAttempt.ok, false);
assert.strictEqual(noBackendAttempt.statusCode, 503);
assert.strictEqual(noBackendAttempt.errorCode, 'WALLET_BACKEND_UNAVAILABLE');

const missingIdemAttempt = await engine.placeOrder({
  ownerUid: 'reseller-manual-1',
  ownerName: 'Manual Reseller',
  ownerEmail: 'manual1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 100,
});
assert.strictEqual(missingIdemAttempt.ok, false);
assert.strictEqual(missingIdemAttempt.statusCode, 400);
assert.strictEqual(missingIdemAttempt.errorCode, 'INVALID_IDEMPOTENCY_KEY');

// BD Mobile number checks
assert.strictEqual(normalizeBangladeshMobileNumber('+880 1712-345678'), '01712345678');
assert.strictEqual(isValidBangladeshMobileNumber('01712345678'), true);
assert.strictEqual(isValidBangladeshMobileNumber('01212345678'), false);
assert.strictEqual(isValidBangladeshMobileNumber('01712345'), false);

// Acceptance Test 1: With NO API configured, default mode is 'manual' and operational immediately
const pubInitial = engine.getPublicConfig();
assert.strictEqual(pubInitial.operationMode, 'manual', 'Default mode must be manual');
assert.strictEqual(pubInitial.isManualModeAvailable, true);
assert.strictEqual(pubInitial.apiConfigured, false);
assert.strictEqual(pubInitial.isApiReady, false);
assert.strictEqual(pubInitial.commission.defaultPercentage, 2);
assert.strictEqual(pubInitial.operators.length, 5);
assert.deepStrictEqual(
  pubInitial.operators.map((o) => o.operatorId),
  ['gp', 'robi', 'airtel', 'banglalink', 'teletalk']
);

// Credit reseller-manual-1 wallet via Main Reseller Wallet Deposit before submitting orders
await backend2.creditTestDeposit('reseller-manual-1', 5000, 'Test wallet deposit');

// Reseller submits Manual Recharge orders of ৳100, ৳500, ৳1000, ৳2000 with NO API configured
const manualAmountsAndExpectedComm: Array<{ amount: number; expectedComm: number; op: 'gp' | 'robi' | 'airtel' | 'banglalink' }> = [
  { amount: 100, expectedComm: 2, op: 'gp' },
  { amount: 500, expectedComm: 10, op: 'robi' },
  { amount: 1000, expectedComm: 20, op: 'airtel' },
  { amount: 2000, expectedComm: 40, op: 'banglalink' },
];

const createdManualOrders: MobileRechargeOrderRecord[] = [];
let expectedBalanceAfterHold = 5000;
for (const entry of manualAmountsAndExpectedComm) {
  const res = await engine.placeOrder({
    ownerUid: 'reseller-manual-1',
    ownerName: 'Manual Reseller',
    ownerEmail: 'manual1@example.com',
    operatorId: entry.op,
    mobileNumber: '01712345678',
    rechargeType: 'prepaid',
    amountBdt: entry.amount,
    idempotencyKey: `idem_manual_${entry.op}_${entry.amount}`,
  });
  expectedBalanceAfterHold -= entry.amount;
  assert.strictEqual(res.ok, true, `Manual recharge of ৳${entry.amount} must succeed without API`);
  assert.strictEqual(res.statusCode, 201);
  assert.strictEqual(res.order?.status, 'pending', 'Manual order must start in pending status');
  assert.strictEqual(res.order?.fulfillmentMode, 'manual');
  assert.strictEqual(res.order?.walletPaymentStatus, 'reserved');
  assert.strictEqual(res.order?.commissionAmountBdt, entry.expectedComm, `2% of ৳${entry.amount} must be ৳${entry.expectedComm}`);
  assert.strictEqual(res.order?.commissionCredited, false, 'Acceptance Test 3: pending order must have zero commission credited');
  assert.strictEqual(res.walletTransaction?.type, 'mobile_recharge_payment_reserve');
  assert.strictEqual(res.walletTransaction?.amount, entry.amount);
  assert.strictEqual(res.availableBalanceBdt, expectedBalanceAfterHold);
  createdManualOrders.push(res.order!);
}

// Acceptance Test 2 & 3: Pending orders appear in Admin Pending queue AND reseller history, with 0 commission transactions
const overviewBefore = await engine.getAdminOverviewAsync();
assert.strictEqual(overviewBefore.orders.filter((o) => o.status === 'pending').length, 4);
assert.strictEqual(backend2.getOrdersForResellerSync('reseller-manual-1').length, 4);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-manual-1').filter((t) => t.type === 'mobile_recharge_commission_credit').length,
  0
);

// Acceptance Test 4: Opening/reading an order must NOT auto-complete it
const inspectedOrder = backend2.getOrderByIdSync(createdManualOrders[0].orderId);
assert.strictEqual(inspectedOrder?.status, 'pending');
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-manual-1').filter((t) => t.type === 'mobile_recharge_commission_credit').length,
  0
);

// Acceptance Test 5: Admin marks each manual order Completed -> Hold finalized (NO double debit) + Main Wallet credited once with exact 2%
let expectedCommCount = 0;
let runningBal = expectedBalanceAfterHold; // 5000 - 3600 = 1400
for (let i = 0; i < createdManualOrders.length; i++) {
  const target = createdManualOrders[i];
  const expectedComm = manualAmountsAndExpectedComm[i].expectedComm;
  const completeRes = await engine.reconcileOrderByAdmin({
    orderId: target.orderId,
    nextStatus: 'completed',
    providerTransactionId: `BKASH-TXN-${i + 100}`,
    adminNote: `Manually recharged ৳${target.amountBdt} via operator app`,
    actorUid: 'admin-uid-1',
    actorEmail: 'smhasibur01324@gmail.com',
  });
  expectedCommCount += 1;
  runningBal += expectedComm;
  assert.strictEqual(completeRes.ok, true);
  assert.strictEqual(completeRes.order?.status, 'completed');
  assert.strictEqual(completeRes.order?.walletPaymentStatus, 'finalized');
  assert.strictEqual(completeRes.order?.commissionCredited, true);
  assert.strictEqual(completeRes.order?.completedByAdminUid, 'admin-uid-1');
  assert.strictEqual(completeRes.order?.completedByAdminEmail, 'smhasibur01324@gmail.com');
  assert(completeRes.order?.completedAt, 'completedAt timestamp must be recorded');
  assert.strictEqual(completeRes.order?.providerTransactionId, `BKASH-TXN-${i + 100}`);
  assert.strictEqual(completeRes.walletTransaction?.transactionId, `WTX-RCH-${target.orderId}`);
  assert.strictEqual(completeRes.walletTransaction?.type, 'mobile_recharge_commission_credit');
  assert.strictEqual(completeRes.walletTransaction?.amount, expectedComm);
  assert.strictEqual(completeRes.walletTransaction?.balanceAfterBdt, runningBal);
  assert.strictEqual(
    backend2.getWalletTransactionsForResellerSync('reseller-manual-1').filter((t) => t.type === 'mobile_recharge_commission_credit').length,
    expectedCommCount
  );
}

// Acceptance Test 7: Repeated completion attempt MUST fail cleanly (409) and NOT duplicate commission
const dupComplete = await engine.reconcileOrderByAdmin({
  orderId: createdManualOrders[0].orderId,
  nextStatus: 'completed',
  adminNote: 'Accidental double-click test',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(dupComplete.ok, false);
assert.strictEqual(dupComplete.statusCode, 409);
assert.strictEqual(dupComplete.errorCode, 'ALREADY_COMPLETED');
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-manual-1').filter((t) => t.type === 'mobile_recharge_commission_credit').length,
  expectedCommCount
);

// Also verify failing an already completed order is blocked
const failCompleted = await engine.reconcileOrderByAdmin({
  orderId: createdManualOrders[0].orderId,
  nextStatus: 'failed',
  adminNote: 'Cannot fail completed order',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(failCompleted.ok, false);
assert.strictEqual(failCompleted.errorCode, 'CANNOT_FAIL_COMPLETED_ORDER');

// Acceptance Test 6: Failed and Cancelled manual orders refund held balance ONCE, get ZERO commission and cannot become Completed
const failCandidate = await engine.placeOrder({
  ownerUid: 'reseller-manual-1',
  ownerName: 'Manual Reseller',
  ownerEmail: 'manual1@example.com',
  operatorId: 'teletalk',
  mobileNumber: '01512345678',
  rechargeType: 'prepaid',
  amountBdt: 300,
  idempotencyKey: 'idem_manual_fail_300',
});
assert.strictEqual(failCandidate.ok, true);
assert.strictEqual(failCandidate.availableBalanceBdt, runningBal - 300);
const markedFailed = await engine.reconcileOrderByAdmin({
  orderId: failCandidate.order!.orderId,
  nextStatus: 'failed',
  adminNote: 'Operator number invalid/inactive',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(markedFailed.ok, true);
assert.strictEqual(markedFailed.order?.status, 'failed');
assert.strictEqual(markedFailed.order?.walletPaymentStatus, 'refunded');
assert.strictEqual(markedFailed.order?.commissionCredited, false);
assert.strictEqual(markedFailed.walletTransaction?.type, 'mobile_recharge_refund');
assert.strictEqual(markedFailed.walletTransaction?.amount, 300);
assert.strictEqual(markedFailed.walletTransaction?.balanceAfterBdt, runningBal);

const cancelCandidate = await engine.placeOrder({
  ownerUid: 'reseller-manual-1',
  ownerName: 'Manual Reseller',
  ownerEmail: 'manual1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345679',
  rechargeType: 'postpaid',
  amountBdt: 400,
  idempotencyKey: 'idem_manual_cancel_400',
});
assert.strictEqual(cancelCandidate.ok, true);
const markedCancelled = await engine.reconcileOrderByAdmin({
  orderId: cancelCandidate.order!.orderId,
  nextStatus: 'cancelled',
  adminNote: 'Customer cancelled before execution',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(markedCancelled.ok, true);
assert.strictEqual(markedCancelled.order?.status, 'cancelled');
assert.strictEqual(markedCancelled.order?.walletPaymentStatus, 'refunded');
assert.strictEqual(markedCancelled.order?.commissionCredited, false);
assert.strictEqual(markedCancelled.walletTransaction?.type, 'mobile_recharge_refund');
assert.strictEqual(markedCancelled.walletTransaction?.amount, 400);
assert.strictEqual(markedCancelled.walletTransaction?.balanceAfterBdt, runningBal);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-manual-1').filter((t) => t.type === 'mobile_recharge_commission_credit').length,
  expectedCommCount
);

// Resurrecting failed/cancelled order to Completed must be rejected
const resurrectBlocked = await engine.reconcileOrderByAdmin({
  orderId: failCandidate.order!.orderId,
  nextStatus: 'completed',
  adminNote: 'Should not allow',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(resurrectBlocked.ok, false);
assert.strictEqual(resurrectBlocked.errorCode, 'INVALID_STATUS_TRANSITION');
console.log('  [PASS] Acceptance Tests 1–7 passed: Manual Recharge works without API, wallet hold/refund & 2% commission credit settle accurately.\n');

// ----------------------------------------------------------------------------
// TEST 3: Acceptance Tests 8–9 — Mode Switching, Preservation & Super Admin Security
// ----------------------------------------------------------------------------
console.log('▶ [TEST 3] Acceptance Tests 8–9: Mode Switching, Historical Preservation & Super Admin Security...');

// Switching to automatic mode before API is configured+enabled must fail with 400
const switchNoApi = engine.updateOperatingMode({
  mode: 'automatic',
  actorUid: 'admin-uid-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(switchNoApi.ok, false);
assert.strictEqual(switchNoApi.statusCode, 400);
assert.strictEqual(switchNoApi.errorCode, 'API_REQUIRED_FOR_AUTOMATIC_MODE');

// Non-super admin cannot set sensitive credentials
const nonSuperAttempt = engine.updateApiConfig({
  isSuperAdmin: false,
  actorUid: 'delegated-admin',
  actorEmail: 'staff@example.com',
  providerName: 'Test Gateway',
  baseUrl: 'https://sandbox.example.com',
  apiKey: 'secret_key_12345',
});
assert.strictEqual(nonSuperAttempt.ok, false);
assert.strictEqual(nonSuperAttempt.statusCode, 403);
assert.strictEqual(nonSuperAttempt.errorCode, 'SUPER_ADMIN_ONLY_CREDENTIALS');

// Super Admin configures & enables API safely
const superSave = engine.updateApiConfig({
  isSuperAdmin: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  providerName: 'Sandbox Telecom Hub',
  baseUrl: 'https://sandbox.example.com',
  endpointPath: '/v1/recharge',
  apiVersion: 'v1',
  mode: 'sandbox',
  enabled: true,
  apiKey: 'rk_test_9876543210',
  apiSecret: 'rs_secret_abcdef12345',
  username: 'alfatiha_sbx',
});
assert.strictEqual(superSave.ok, true);

// Secrets must NEVER appear unmasked in public config or admin overview
const pubAfterSave = engine.getPublicConfig();
assert.strictEqual(pubAfterSave.isApiReady, true);
assert.strictEqual(pubAfterSave.operationMode, 'manual', 'Saving API config does not silently switch mode until Admin chooses Automatic');
const pubJson = JSON.stringify(pubAfterSave);
assert(!pubJson.includes('rk_test_9876543210') && !pubJson.includes('rs_secret_abcdef12345'), 'Public config must never leak secrets');
const overviewAfterSave = engine.getAdminOverview();
const overviewJson = JSON.stringify(overviewAfterSave.apiMetadata);
assert(!overviewJson.includes('rk_test_9876543210') && !overviewJson.includes('rs_secret_abcdef12345'), 'Admin metadata must mask secrets');
assert.strictEqual(overviewAfterSave.apiMetadata.maskedApiKey, '••••3210');

// Now Admin switches to 'automatic' mode -> must succeed and preserve all 6 existing manual orders
const switchAutoOk = engine.updateOperatingMode({
  mode: 'automatic',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(switchAutoOk.ok, true);
assert.strictEqual(engine.getPublicConfig().operationMode, 'automatic');
assert.strictEqual(backend2.getOrdersForResellerSync('reseller-manual-1').length, 6, 'Existing manual orders preserved after switching to Automatic');

// Empty API credentials cannot be enabled, and default testConnection must remain honest without faking success
const emptyEnableAttempt = engine.updateApiConfig({
  isSuperAdmin: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  baseUrl: '',
  enabled: true,
});
assert.strictEqual(emptyEnableAttempt.ok, false);
assert.strictEqual(emptyEnableAttempt.statusCode, 400);
assert.strictEqual(emptyEnableAttempt.errorCode, 'API_CREDENTIALS_REQUIRED');

// Verify unconfigured Real HTTP adapter connection check returns honest not_configured (no fake connection success)
const realUnconfiguredEngine = new MobileRechargeEngine({
  stateFilePath: path.join(tmpDir, 'unconfigured-real-state.json'),
  secretsFilePath: path.join(tmpDir, 'unconfigured-real-secrets.enc.json'),
  getEncryptionKey: () => testKey,
});
const honestUnconfiguredTest = await realUnconfiguredEngine.testApiConnection({
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(honestUnconfiguredTest.ok, false);
assert.strictEqual(honestUnconfiguredTest.connectionStatus, 'not_configured');
assert.strictEqual(realUnconfiguredEngine.getPublicConfig().operationMode, 'manual');

// Verify authType / authHeaderName encryption & header construction
const authCheckConfig = realUnconfiguredEngine.updateApiConfig({
  isSuperAdmin: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  providerName: 'Future Gateway',
  baseUrl: 'https://future-api.example',
  endpointPath: '/v1/recharge',
  authType: 'bearer_token',
  authHeaderName: 'X-Custom-Auth',
  enabled: true,
  apiKey: 'secret-bearer-token-99',
});
assert.strictEqual(authCheckConfig.ok, true);
assert.strictEqual(realUnconfiguredEngine.getAdminOverview().apiMetadata.authType, 'bearer_token');
assert.strictEqual(realUnconfiguredEngine.getAdminOverview().apiMetadata.authHeaderName, 'X-Custom-Auth');
const builtBearerHeaders = buildProviderAuthHeaders({
  apiMetadata: realUnconfiguredEngine.getAdminOverview().apiMetadata,
  secrets: realUnconfiguredEngine.getRawSecretsForServerUse(),
});
assert.strictEqual(builtBearerHeaders.Authorization, 'Bearer secret-bearer-token-99');

// Disable API while in automatic mode -> MUST automatically revert to Manual Mode cleanly (never leave Automatic broken)
engine.updateApiConfig({
  isSuperAdmin: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  enabled: false,
});
assert.strictEqual(engine.getPublicConfig().operationMode, 'manual', 'Disabling API must automatically revert mode to manual');
await backend2.creditTestDeposit('reseller-1', 200, 'Manual fallback balance after API disable');
const autoRevertedManualOrder = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 100,
  idempotencyKey: 'idem_reverted_manual_after_disable',
});
assert.strictEqual(autoRevertedManualOrder.ok, true, 'Manual order must continue working seamlessly when API is disabled');
assert.strictEqual(autoRevertedManualOrder.order?.fulfillmentMode, 'manual');
assert.strictEqual(autoRevertedManualOrder.order?.status, 'pending');

// Re-enable API & re-select Automatic Mode for Automatic mode tests
engine.updateApiConfig({
  isSuperAdmin: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  enabled: true,
});
const reSwitchAuto = engine.updateOperatingMode({
  mode: 'automatic',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(reSwitchAuto.ok, true);
assert.strictEqual(engine.getPublicConfig().operationMode, 'automatic');

// Update operator limits (GP min 50, max 2000, prepaid only; Robi disabled)
const opUpdate = engine.updateOperators({
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
  operators: {
    gp: { minAmountBdt: 50, maxAmountBdt: 2000, supportedTypes: ['prepaid'] },
    robi: { enabled: false },
  },
});
assert.strictEqual(opUpdate.ok, true);

// Test rejected amount below Admin dynamic min (৳30 < ৳50)
const belowMin = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 30,
  idempotencyKey: 'idem_below_min_30',
});
assert.strictEqual(belowMin.ok, false);
assert.strictEqual(belowMin.errorCode, 'AMOUNT_OUT_OF_RANGE');

// Test unsupported type (GP postpaid disabled by Admin)
const unsupportedType = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'postpaid',
  amountBdt: 100,
  idempotencyKey: 'idem_unsupported_postpaid',
});
assert.strictEqual(unsupportedType.ok, false);
assert.strictEqual(unsupportedType.errorCode, 'UNSUPPORTED_RECHARGE_TYPE');

// Test disabled operator (Robi)
const disabledOp = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'robi',
  mobileNumber: '01812345678',
  rechargeType: 'prepaid',
  amountBdt: 100,
  idempotencyKey: 'idem_disabled_robi',
});
assert.strictEqual(disabledOp.ok, false);
assert.strictEqual(disabledOp.errorCode, 'OPERATOR_UNAVAILABLE');
console.log('  [PASS] Mode switching, historical preservation, dynamic operator rules & Super Admin security verified.\n');

// ----------------------------------------------------------------------------
// TEST 4: Automatic API Lifecycles, Callback Security, Idempotency & Safe Reversal
// ----------------------------------------------------------------------------
console.log('▶ [TEST 4] Verifying Automatic API Order Lifecycles, Callback Security, Idempotency & Reversal...');

await backend2.creditTestDeposit('reseller-1', 5000, 'Initial automatic test deposit');

// A. Automatic order starts in 'processing' -> Hold deducted, ZERO commission credited
mockAdapterBehavior = 'processing';
const procOrderRes = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 1000,
  idempotencyKey: 'idem_test_1000_a',
});
assert.strictEqual(procOrderRes.ok, true);
assert.strictEqual(procOrderRes.order?.fulfillmentMode, 'automatic');
assert.strictEqual(procOrderRes.order?.status, 'processing');
assert.strictEqual(procOrderRes.order?.walletPaymentStatus, 'reserved');
assert.strictEqual(procOrderRes.availableBalanceBdt, 4100);
assert.strictEqual(procOrderRes.order?.commissionAmountBdt, 20); // 2% of 1000 = 20
assert.strictEqual(procOrderRes.order?.commissionCredited, false);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === procOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  0
);

// B. Admin attempts to manually mark unverified AUTOMATIC order Successful -> BLOCKED without allowManualFallback
const blockedManualSuccess = await engine.reconcileOrderByAdmin({
  orderId: procOrderRes.order!.orderId,
  nextStatus: 'successful',
  adminNote: 'Trying to force automatic order success without provider verification',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(blockedManualSuccess.ok, false);
assert.strictEqual(blockedManualSuccess.errorCode, 'UNVERIFIED_PROVIDER_CONFIRMATION');

// B2. Separate stalled automatic order CAN be completed via explicit Manual Processing Fallback (requires adminNote)
mockAdapterBehavior = 'processing';
const stalledAutoOrderRes = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 200,
  idempotencyKey: 'idem_stalled_auto_fallback_200',
});
assert.strictEqual(stalledAutoOrderRes.ok, true);
assert.strictEqual(stalledAutoOrderRes.order?.status, 'processing');

const missingNoteFallback = await engine.reconcileOrderByAdmin({
  orderId: stalledAutoOrderRes.order!.orderId,
  nextStatus: 'completed',
  allowManualFallback: true,
  adminNote: '',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(missingNoteFallback.ok, false);
assert.strictEqual(missingNoteFallback.errorCode, 'REASON_REQUIRED');

const manualFallbackComplete = await engine.reconcileOrderByAdmin({
  orderId: stalledAutoOrderRes.order!.orderId,
  nextStatus: 'completed',
  allowManualFallback: true,
  providerTransactionId: 'MANUAL-FALLBACK-771',
  adminNote: 'API stalled at gateway; completed manually via operator portal',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(manualFallbackComplete.ok, true);
assert.strictEqual(manualFallbackComplete.order?.status, 'completed');
assert.strictEqual(manualFallbackComplete.order?.providerResponseStatus, 'MANUAL_FALLBACK_COMPLETED_BY_ADMIN');
assert.strictEqual(manualFallbackComplete.order?.commissionCredited, true);
assert.strictEqual(manualFallbackComplete.order?.commissionAmountBdt, 4);
assert.strictEqual(manualFallbackComplete.walletTransaction?.type, 'mobile_recharge_commission_credit');

// Cleanly reset commission count tracking before Test C/D checks on procOrderRes: verify procOrderRes itself still has 0 commission credited
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === procOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  0
);

// C. Unverified callback signature -> REJECTED (401), zero commission
const forgedCallback = await engine.processProviderCallback({
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'TXN-FORGED-999',
  status: 'successful',
  amountBdt: 1000,
  signatureHeader: '0000000000000000000000000000000000000000000000000000000000000000',
});
assert.strictEqual(forgedCallback.ok, false);
assert.strictEqual(forgedCallback.statusCode, 401);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === procOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  0
);

// D. Verified Provider Callback confirms 'successful' -> Finalizes hold + Credits Main Wallet ONCE (+৳20)
const validSig = computeCallbackHmacSignature({
  secret: 'rs_secret_abcdef12345',
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'PRV-LIVE-8801',
  status: 'successful',
  amountBdt: 1000,
});
const verifiedCallback = await engine.processProviderCallback({
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'PRV-LIVE-8801',
  status: 'successful',
  amountBdt: 1000,
  signatureHeader: validSig,
});
assert.strictEqual(verifiedCallback.ok, true);
assert.strictEqual(verifiedCallback.order?.status, 'successful');
assert.strictEqual(verifiedCallback.order?.walletPaymentStatus, 'finalized');
assert.strictEqual(verifiedCallback.order?.commissionCredited, true);
assert.strictEqual(verifiedCallback.walletTransaction?.type, 'mobile_recharge_commission_credit');
assert.strictEqual(verifiedCallback.walletTransaction?.amount, 20);
assert.strictEqual(verifiedCallback.walletTransaction?.balanceAfterBdt, 3924);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === procOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  1
);

// E. Duplicate successful callback -> Ignored cleanly, NO duplicate commission
const dupCallback = await engine.processProviderCallback({
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'PRV-LIVE-8801',
  status: 'successful',
  amountBdt: 1000,
  signatureHeader: validSig,
});
assert.strictEqual(dupCallback.ok, true);
assert.strictEqual(dupCallback.duplicateIgnored, true);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === procOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  1
);

// F. Change commission rate to 5% -> NEW order gets 5%, historical orders retain 2% snapshot
const commUpdate = engine.updateCommissionSettings({
  enabled: true,
  defaultPercentage: 5,
  appliesToAllEnabledOperators: true,
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(commUpdate.ok, true);
assert.strictEqual(backend2.getOrderByIdSync(procOrderRes.order!.orderId)?.commissionAmountBdt, 20);

// G. Failed automatic order -> Principal refunded immediately, Zero commission credited
mockAdapterBehavior = 'failed';
const failedOrderRes = await engine.placeOrder({
  ownerUid: 'reseller-1',
  ownerName: 'Reseller One',
  ownerEmail: 'r1@example.com',
  operatorId: 'airtel',
  mobileNumber: '01612345678',
  rechargeType: 'prepaid',
  amountBdt: 500,
  idempotencyKey: 'idem_auto_failed_500',
});
assert.strictEqual(failedOrderRes.ok, true);
assert.strictEqual(failedOrderRes.order?.status, 'failed');
assert.strictEqual(failedOrderRes.order?.walletPaymentStatus, 'refunded');
assert.strictEqual(failedOrderRes.availableBalanceBdt, 3924, 'Failed provider dispatch refunds ৳500 immediately');
assert.strictEqual(failedOrderRes.order?.commissionAmountBdt, 25); // 5% snapshot
assert.strictEqual(failedOrderRes.order?.commissionCredited, false);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.orderId === failedOrderRes.order!.orderId && t.type === 'mobile_recharge_commission_credit').length,
  0
);

// H. Refunded order after Successful -> Safely reverses commission + refunds principal ONCE, never double-deducts
const refundSig = computeCallbackHmacSignature({
  secret: 'rs_secret_abcdef12345',
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'PRV-REF-8801',
  status: 'refunded',
  amountBdt: 1000,
});
const refundRes = await engine.processProviderCallback({
  orderId: procOrderRes.order!.orderId,
  providerTransactionId: 'PRV-REF-8801',
  status: 'refunded',
  amountBdt: 1000,
  signatureHeader: refundSig,
});
assert.strictEqual(refundRes.ok, true);
assert.strictEqual(refundRes.order?.commissionReversed, true);
assert.strictEqual(refundRes.order?.walletPaymentStatus, 'refunded');
assert.strictEqual(refundRes.walletTransaction?.type, 'mobile_recharge_refund');
assert.strictEqual(refundRes.walletTransaction?.direction, 'credit');
assert.strictEqual(refundRes.walletTransaction?.amount, 1000);
const revTxns = backend2
  .getWalletTransactionsForResellerSync('reseller-1')
  .filter((t) => t.type === 'mobile_recharge_commission_reversal' && t.orderId === procOrderRes.order!.orderId);
assert.strictEqual(revTxns.length, 1);
assert.strictEqual(revTxns[0].direction, 'debit');
assert.strictEqual(revTxns[0].amount, 20);

// Second refund attempt via Admin reconciliation must NOT double-deduct or double-refund
const repeatRefund = await engine.reconcileOrderByAdmin({
  orderId: procOrderRes.order!.orderId,
  nextStatus: 'refunded',
  adminNote: 'Repeated refund click check',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(repeatRefund.ok, true);
assert.strictEqual(repeatRefund.walletTransaction, null);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.type === 'mobile_recharge_commission_reversal').length,
  1
);
assert.strictEqual(
  backend2.getWalletTransactionsForResellerSync('reseller-1').filter((t) => t.type === 'mobile_recharge_refund' && t.orderId === procOrderRes.order!.orderId).length,
  1
);

// Switch back from automatic -> manual preserves all automatic and manual orders
const switchBackManual = engine.updateOperatingMode({
  mode: 'manual',
  actorUid: 'super-admin',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(switchBackManual.ok, true);
assert.strictEqual(backend2.getOrdersForResellerSync('reseller-1').length, 4);
assert.strictEqual(backend2.getOrdersForResellerSync('reseller-manual-1').length, 6);
assert.strictEqual(backend2.getOrdersForResellerSync('reseller-2').length, 0);

fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('  [PASS] Automatic callback security, idempotency, rate isolation, reversal & round-trip mode switching verified.\n');

// ----------------------------------------------------------------------------
// TEST 5: Live Express Endpoints Security & HTTP Contract Checks (Port 3000)
// ----------------------------------------------------------------------------
console.log('▶ [TEST 5] Verifying Live Express Endpoints on http://localhost:3000...');
const liveCfg = await fetchJson('/api/mobile-recharge/config');
assert.strictEqual(liveCfg.status, 200);
assert.strictEqual(liveCfg.body?.ok, true);
assert.strictEqual(liveCfg.body?.config?.operationMode, 'manual', 'Live config should default to manual mode');
assert.strictEqual(liveCfg.body?.config?.isManualModeAvailable, true);
assert(Array.isArray(liveCfg.body?.config?.operators) && liveCfg.body.config.operators.length === 5);

const unauthOrder = await fetchJson('/api/mobile-recharge/orders', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ operatorId: 'gp', mobileNumber: '01712345678', rechargeType: 'prepaid', amountBdt: 100 }),
});
assert.strictEqual(unauthOrder.status, 401, 'Unauthenticated order submission must return 401');

const unauthAdminOverview = await fetchJson('/api/admin/mobile-recharge/overview');
assert.strictEqual(unauthAdminOverview.status, 401, 'Unauthenticated admin overview must return 401');

const unauthModeSwitch = await fetchJson('/api/admin/mobile-recharge/mode', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ mode: 'automatic' }),
});
assert.strictEqual(unauthModeSwitch.status, 401, 'Unauthenticated mode switch must return 401');

const forgedModeSwitch = await fetchJson('/api/admin/mobile-recharge/mode', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer phase2-reseller-token-xyz',
  },
  body: JSON.stringify({ mode: 'automatic' }),
});
assert.strictEqual(forgedModeSwitch.status, 401, 'Forged token on mode switch must return 401');

// Non-admin user policy must resolve to NOT_ADMIN (HTTP 403) and live Express token checks enforce real Firebase Identity Toolkit verification (401)
const nonAdminPolicyRes = await resolveServerAdminAuthorization({
  uid: 'phase2-test-reseller-uid',
  email: 'reseller-phase2@example.com',
  emailVerified: true,
  idToken: 'phase2-reseller-token-xyz',
  lookupAdminsDoc: async () => null,
});
assert.strictEqual(nonAdminPolicyRes.isAdmin, false, 'Non-admin reseller must fail admin policy check (403)');
assert.strictEqual(nonAdminPolicyRes.reasonCode, 'NOT_ADMIN');

const unauthMyOrders = await fetchJson('/api/mobile-recharge/orders/my');
assert.strictEqual(unauthMyOrders.status, 401, 'Unauthenticated /orders/my must return 401');

const forgedAdminOverview = await fetchJson('/api/admin/mobile-recharge/overview', {
  headers: { Authorization: 'Bearer phase2-reseller-token-xyz' },
});
assert.strictEqual(
  forgedAdminOverview.status,
  401,
  'Live verifyAdminRequest rejects synthetic/forged tokens with 401'
);

const forgedMyOrders = await fetchJson('/api/mobile-recharge/orders/my', {
  headers: { Authorization: 'Bearer phase2-reseller-token-xyz' },
});
assert.strictEqual(
  forgedMyOrders.status,
  401,
  'Live verifyAuthenticatedUserRequest rejects synthetic/forged tokens with 401'
);

// Existing platform endpoint check
const topSellingRes = await fetchJson('/api/products/top-selling');
assert.strictEqual(topSellingRes.status, 200);
assert.strictEqual(topSellingRes.body?.ok, true);

// Forged webhook to live Express callback must fail with 401 or 404
const liveForgedCallback = await fetchJson('/api/mobile-recharge/callback', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ orderId: 'RCH-NONE', providerTransactionId: 'PRV-1', status: 'successful' }),
});
assert(liveForgedCallback.status === 401 || liveForgedCallback.status === 404);
console.log('  [PASS] Live Express HTTP auth, role, mode endpoint, and callback security verified.\n');

// ----------------------------------------------------------------------------
// TEST 6: Redesigned UI, Exact Commission Decimals, Open Max Limit, Banner & Offers
// ----------------------------------------------------------------------------
console.log('▶ [TEST 6] Verifying UI Redesign, Exact Decimal Commission (৳0.40), Open Max, Banner & Offers...');

const viewSrc = fs.readFileSync(
  path.join(process.cwd(), 'src/components/views/MobileRechargeView.tsx'),
  'utf8'
);

// 1. Top 3 navigation tabs & tab isolation
assert(viewSrc.includes("label: 'রিচার্জ'"), 'Tab 1 "রিচার্জ" must exist');
assert(viewSrc.includes("label: 'নিয়মিত অফার'"), 'Tab 2 "নিয়মিত অফার" must exist');
assert(viewSrc.includes("label: 'রিচার্জ হিস্টরি'"), 'Tab 3 "রিচার্জ হিস্টরি" must exist');
const tab1Section = viewSrc.slice(
  viewSrc.indexOf("activeTab === 'recharge'"),
  viewSrc.indexOf("activeTab === 'offers'")
);
assert(
  !tab1Section.includes('orders.map('),
  'Recharge History list MUST NOT appear inside Tab 1 (রিচার্জ)'
);

// 2. Exact Bengali labels, preview popup, press-and-hold, success message, no 5-min fake claim
for (const requiredText of [
  'মোবাইল নাম্বার লিখুন',
  'টাকার পরিমাণ',
  'অপারেটর নির্বাচন করুন',
  'প্রিপেইড/পোস্টপেইড নির্বাচন করুন',
  'পরবর্তী ধাপে যান',
  'মোবাইল রিচার্জ প্রিভিউ',
  'চেপে ধরুন',
  'রিচার্জ অনুরোধ সফলভাবে জমা হয়েছে!',
  'আপনার রিচার্জ অনুরোধটি গ্রহণ করা হয়েছে।',
  'হোম পেজে ফিরে যান',
  'বর্তমানে কোনো অফার নেই।',
  'অপেক্ষমাণ',
  'প্রক্রিয়াধীন',
  'সফল',
  'ব্যর্থ',
  'বাতিল',
  'ফেরত',
]) {
  assert(viewSrc.includes(requiredText), `MobileRechargeView must contain "${requiredText}"`);
}
assert(!viewSrc.includes('৫ মিনিট') && !viewSrc.includes('5 min'), 'Must not contain fake 5-minute completion guarantees');
assert(!viewSrc.includes('?? 5000'), 'UI must not hardcode an arbitrary 5000 max fallback');

// 3. Exact decimal commission calculations & formatting
assert.strictEqual(formatExactRechargeBdt(0.4), '৳0.40', '2% of ৳20 must display as ৳0.40');
assert.strictEqual(formatExactRechargeBdt(1), '৳1', '2% of ৳50 must display as ৳1');
assert.strictEqual(formatExactRechargeBdt(2), '৳2', '2% of ৳100 must display as ৳2');
assert.strictEqual(formatExactRechargeBdt(10), '৳10', '2% of ৳500 must display as ৳10');
assert.strictEqual(formatExactRechargeBdt(20), '৳20', '2% of ৳1,000 must display as ৳20');

// 4. Soft BD prefix operator auto-detection
assert.strictEqual(detectOperatorFromBdMobile('01712345678'), 'gp');
assert.strictEqual(detectOperatorFromBdMobile('01312345678'), 'gp');
assert.strictEqual(detectOperatorFromBdMobile('01812345678'), 'robi');
assert.strictEqual(detectOperatorFromBdMobile('01612345678'), 'airtel');
assert.strictEqual(detectOperatorFromBdMobile('01912345678'), 'banglalink');
assert.strictEqual(detectOperatorFromBdMobile('01412345678'), 'banglalink');
assert.strictEqual(detectOperatorFromBdMobile('01512345678'), 'teletalk');

// 5. Engine tests for ৳20 min, ৳0.40 commission, unlimited default max, banner & offers CRUD
const tmpDir6 = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-rch-ui-'));
const backend6 = createInMemoryTransactionalTestBackend();
const engine6 = new MobileRechargeEngine({
  stateFilePath: path.join(tmpDir6, 'state.json'),
  secretsFilePath: path.join(tmpDir6, 'secrets.enc.json'),
  getEncryptionKey: () => testKey,
  walletBackend: backend6,
});

await backend6.creditTestDeposit(
  'reseller-dec-1',
  12000,
  'Test wallet deposit for decimal & open max verification'
);

// Default operators allow null maxAmountBdt (no arbitrary 5000 cap) and min 20
const order20 = await engine6.placeOrder({
  ownerUid: 'reseller-dec-1',
  ownerName: 'Decimal Reseller',
  ownerEmail: 'dec@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 20,
  idempotencyKey: 'idem_dec_20_order',
});
assert.strictEqual(order20.ok, true);
assert.strictEqual(order20.order?.commissionAmountBdt, 0.4, '2% of ৳20 must be exact 0.4');
assert.strictEqual(order20.availableBalanceBdt, 11980);

const complete20 = await engine6.reconcileOrderByAdmin({
  orderId: order20.order!.orderId,
  nextStatus: 'completed',
  adminNote: 'Decimal precision settlement test',
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(complete20.ok, true);
assert.strictEqual(complete20.walletTransaction?.amount, 0.4);
assert.strictEqual(complete20.walletTransaction?.balanceAfterBdt, 11980.4);

const below20 = await engine6.placeOrder({
  ownerUid: 'reseller-dec-1',
  ownerName: 'Decimal Reseller',
  ownerEmail: 'dec@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 19,
  idempotencyKey: 'idem_below_20_order',
});
assert.strictEqual(below20.ok, false, 'Below ৳20 minimum must be rejected');

const order10000 = await engine6.placeOrder({
  ownerUid: 'reseller-dec-1',
  ownerName: 'Decimal Reseller',
  ownerEmail: 'dec@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 10000,
  idempotencyKey: 'idem_open_max_10000',
});
assert.strictEqual(order10000.ok, true, 'Amount > 5000 must be allowed when no fixed max is configured');
assert.strictEqual(order10000.order?.commissionAmountBdt, 200);

// Banner update
const bannerRes = engine6.updateBanner({
  enabled: true,
  titleBn: 'ঈদ স্পেশাল রিচার্জ ক্যাম্পেইন',
  subtitleBn: 'প্রতি রিচার্জে ২% কমিশন',
  badgeBn: 'বিশেষ অফার',
  imageUrl: UPLOADED_MOBILE_RECHARGE_BANNER_SRC,
  useGradient: false,
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(bannerRes.ok, true);
assert.strictEqual(engine6.getPublicConfig().banner?.titleBn, 'ঈদ স্পেশাল রিচার্জ ক্যাম্পেইন');
assert.strictEqual(engine6.getPublicConfig().banner?.imageUrl, UPLOADED_MOBILE_RECHARGE_BANNER_SRC);

// Regular Offers: empty by default, draft hidden, published visible, edit & delete work
assert.strictEqual(engine6.getPublicConfig().offers?.length, 0, 'Must have 0 hardcoded offers by default');

const draftOffer = engine6.upsertOffer({
  title: 'ড্রাফট অফার',
  operatorId: 'gp',
  amountBdt: 200,
  benefitDescription: 'অতিরিক্ত ৫ টাকা ক্যাশব্যাক',
  validityText: '৭ দিন',
  status: 'active',
  publicationStatus: 'draft',
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(draftOffer.ok, true);
assert.strictEqual(engine6.getPublicConfig().offers?.length, 0, 'Draft offers must NOT be visible to resellers');

const pubOffer = engine6.upsertOffer({
  offerId: draftOffer.offer!.offerId,
  title: 'জিপি ২০০ টাকা বিশেষ অফার',
  operatorId: 'gp',
  amountBdt: 200,
  benefitDescription: 'অতিরিক্ত ৫ টাকা ক্যাশব্যাক',
  validityText: '৭ দিন',
  status: 'active',
  publicationStatus: 'published',
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(pubOffer.ok, true);
assert.strictEqual(engine6.getPublicConfig().offers?.length, 1);
assert.strictEqual(engine6.getPublicConfig().offers?.[0]?.title, 'জিপি ২০০ টাকা বিশেষ অফার');

const delOffer = engine6.deleteOffer({
  offerId: pubOffer.offer!.offerId,
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(delOffer.ok, true);
assert.strictEqual(engine6.getPublicConfig().offers?.length, 0);

fs.rmSync(tmpDir6, { recursive: true, force: true });

// 6. Live Express auth guards on new banner & offer Admin endpoints
const unauthBanner = await fetchJson('/api/admin/mobile-recharge/banner', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ titleBn: 'Forged' }),
});
assert.strictEqual(unauthBanner.status, 401, 'Unauthenticated banner update must return 401');

const unauthOffer = await fetchJson('/api/admin/mobile-recharge/offers', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'Forged Offer' }),
});
assert.strictEqual(unauthOffer.status, 401, 'Unauthenticated offer create must return 401');

console.log('  [PASS] Redesigned UI, exact decimal commission, open max, banner & offers verified.\n');

// ----------------------------------------------------------------------------
// TEST 7: Uploaded Banner Asset + Main Reseller Wallet Payment & Concurrency
// ----------------------------------------------------------------------------
console.log('▶ [TEST 7] Verifying Uploaded Banner Asset, Wallet Balance Guard, Deposit Redirect & Race Protection...');

// 1. Uploaded banner asset exists on disk and is default without placeholder/generation
const bannerDiskPath = path.join(process.cwd(), 'public/assets/aistudio/1794561035957_9bf7fb3c.jpg');
assert(fs.existsSync(bannerDiskPath), 'Exact uploaded banner file must exist in public/assets/aistudio/');
assert.strictEqual(UPLOADED_MOBILE_RECHARGE_BANNER_SRC, '/assets/aistudio/1794561035957_9bf7fb3c.jpg');
assert(
  typeof liveCfg.body?.config?.banner?.imageUrl === 'string' &&
    liveCfg.body.config.banner.imageUrl.trim().length > 0,
  'Live config banner imageUrl must be a valid non-empty string'
);

// 2. Banner is placed directly below tabs (outside activeTab === 'recharge') with aspect-ratio preserved (w-full h-auto)
const navEndIdx = viewSrc.indexOf('</nav>');
const tab1StartIdx = viewSrc.indexOf("activeTab === 'recharge'");
assert(navEndIdx > 0 && tab1StartIdx > navEndIdx, 'Navigation tabs must precede Tab 1');
const betweenTabsAndTab1 = viewSrc.slice(navEndIdx, tab1StartIdx);
assert(
  betweenTabsAndTab1.includes('UPLOADED_MOBILE_RECHARGE_BANNER_SRC') &&
    betweenTabsAndTab1.includes('w-full h-auto block') &&
    !betweenTabsAndTab1.includes('object-cover'),
  'Uploaded banner must be placed directly below the 3 tabs with full-width aspect-preserving w-full h-auto and no object-cover cropping'
);

// 3. Insufficient balance Bangla text, preview wallet breakdown, and Deposit redirect present
assert.strictEqual(
  MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN,
  'আপনার Main Reseller Wallet-এ পর্যাপ্ত ব্যালেন্স নেই। অনুগ্রহ করে Deposit করে ব্যালেন্স যোগ করুন।'
);
for (const token of [
  'MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN',
  'Deposit করে ব্যালেন্স যোগ করুন',
  'উপলব্ধ Main Reseller Wallet ব্যালেন্স',
  'কর্তনযোগ্য রিচার্জ পরিমাণ',
  'রিচার্জের পর সম্ভাব্য অবশিষ্ট ব্যালেন্স',
  'alfatiha_reseller_dashboard_tab',
]) {
  assert(viewSrc.includes(token), `MobileRechargeView must include "${token}"`);
}
const dashSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/views/ResellerDashboardView.tsx'), 'utf8');
assert(
  dashSrc.includes('alfatiha_reseller_dashboard_tab') && dashSrc.includes("'deposit_balance'"),
  'ResellerDashboardView must support deep-linking to deposit_balance from Mobile Recharge'
);
const fbClientSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/firebaseClient.ts'), 'utf8');
assert(
  !fbClientSrc.includes('Math.round(raw.availableBalanceBdt)'),
  'subscribeToResellerWallet must preserve 2-decimal precision instead of Math.round truncation'
);

// 4. Engine insufficient balance guard, banner persistence on unrelated admin updates, and concurrent race protection
const tmpDir7 = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-rch-wpay-'));
const backend7 = createInMemoryTransactionalTestBackend();
const engine7 = new MobileRechargeEngine({
  stateFilePath: path.join(tmpDir7, 'state.json'),
  secretsFilePath: path.join(tmpDir7, 'secrets.enc.json'),
  getEncryptionKey: () => testKey,
  walletBackend: backend7,
});

// Zero balance blocks order completely
const zeroBalAttempt = await engine7.placeOrder({
  ownerUid: 'reseller-w7',
  ownerName: 'Wallet Seven',
  ownerEmail: 'w7@example.com',
  operatorId: 'gp',
  mobileNumber: '01712345678',
  rechargeType: 'prepaid',
  amountBdt: 100,
  idempotencyKey: 'idem_zero_bal_w7',
});
assert.strictEqual(zeroBalAttempt.ok, false);
assert.strictEqual(zeroBalAttempt.errorCode, 'INSUFFICIENT_WALLET_BALANCE');
assert.strictEqual(zeroBalAttempt.messageBn, MOBILE_RECHARGE_INSUFFICIENT_WALLET_BN);
assert.strictEqual(backend7.getOrdersForResellerSync('reseller-w7').length, 0);
assert.strictEqual(backend7.getWalletTransactionsForResellerSync('reseller-w7').length, 0);

// Banner remains intact when updating commission & operators
engine7.updateCommissionSettings({
  enabled: true,
  defaultPercentage: 2,
  appliesToAllEnabledOperators: true,
  actorUid: 'admin-1',
  actorEmail: 'smhasibur01324@gmail.com',
});
assert.strictEqual(engine7.getPublicConfig().banner?.imageUrl, UPLOADED_MOBILE_RECHARGE_BANNER_SRC);

// Concurrent double-submit / overdraft protection (৳1000 wallet vs two simultaneous ৳600 requests)
await backend7.creditTestDeposit('reseller-w7', 1000, 'Race test deposit');

const [raceA, raceB] = await Promise.all([
  engine7.placeOrder({
    ownerUid: 'reseller-w7',
    ownerName: 'Wallet Seven',
    ownerEmail: 'w7@example.com',
    operatorId: 'gp',
    mobileNumber: '01712345678',
    rechargeType: 'prepaid',
    amountBdt: 600,
    idempotencyKey: 'race-a-600',
  }),
  engine7.placeOrder({
    ownerUid: 'reseller-w7',
    ownerName: 'Wallet Seven',
    ownerEmail: 'w7@example.com',
    operatorId: 'robi',
    mobileNumber: '01812345678',
    rechargeType: 'prepaid',
    amountBdt: 600,
    idempotencyKey: 'race-b-600',
  }),
]);
const successes = [raceA, raceB].filter((r) => r.ok);
const failures = [raceA, raceB].filter((r) => !r.ok);
assert.strictEqual(successes.length, 1, 'Exactly one concurrent ৳600 order can succeed out of ৳1000 wallet');
assert.strictEqual(failures.length, 1, 'Second concurrent ৳600 order must be rejected for insufficient balance');
assert.strictEqual(failures[0].errorCode, 'INSUFFICIENT_WALLET_BALANCE');
assert.strictEqual(backend7.getWalletSync('reseller-w7').availableBalanceBdt, 400);

fs.rmSync(tmpDir7, { recursive: true, force: true });
console.log('  [PASS] Uploaded banner, wallet payment flow, Deposit deep-link, decimal precision & concurrency protection verified.\n');

console.log('======================================================================');
console.log('  ALL PHASE 2 DUAL-MODE MOBILE RECHARGE TESTS PASSED');
console.log('======================================================================');

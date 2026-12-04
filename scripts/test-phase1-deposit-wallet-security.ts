import assert from 'node:assert';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  startServer,
  verifiedTokenCache,
  invalidateTokenCache,
} from '../server.js';
import {
  type AdjustResellerWalletParams,
  type AdjustResellerWalletResult,
  type SettleZiniPayWalletDepositParams,
  type SettleZiniPayWalletDepositResult,
  type SubmitManualDepositParams,
  type SubmitManualDepositResult,
  type VerifyManualDepositParams,
  type VerifyManualDepositResult,
  type WalletDepositBackend,
  RestTokenWalletDepositBackend,
  decodeRestDocument,
  encodeRestFieldValue,
  bdtToPoishaExact,
  poishaToBdtExact,
  normalizeDepositTrxId,
  hashNormalizedTrxId,
  buildWalletTrxLockId,
  buildWalletDepositIdemId,
  buildZiniPaySettlementLockId,
  sha256Hex,
} from '../src/server/walletDepositBackend.js';
import {
  RestTokenZiniPayInvoiceStore,
  createSharedMemoryZiniPayInvoiceStore,
} from '../src/server/zinipayInvoiceStore.js';
import type {
  ResellerWalletRecord,
  WalletDepositRequestRecord,
  WalletTransactionRecord,
} from '../src/types/commerce.js';

interface DepositFaultState {
  readQuotaError: boolean;
  writeFailureError: boolean;
  commitConflictError: boolean;
}

function createSharedAuthoritativeDepositBackend(): WalletDepositBackend & {
  faults: DepositFaultState;
  seedWallet: (uid: string, initial: Partial<ResellerWalletRecord>) => void;
  getWalletRaw: (uid: string) => ResellerWalletRecord;
  getDepositRaw: (depositId: string) => WalletDepositRequestRecord | undefined;
  getTransactionsForUser: (uid: string) => WalletTransactionRecord[];
  getAuditLogCount: () => number;
  seedLegacyDeposit: (dep: Partial<WalletDepositRequestRecord> & { depositId: string; transactionId: string }) => void;
  seedLegacyOrder: (order: { orderId: string; ownerUid: string; deliveryChargeTransactionId: string; paymentVerificationStatus: string }) => void;
} {
  const wallets = new Map<string, ResellerWalletRecord>();
  const deposits = new Map<string, WalletDepositRequestRecord>();
  const transactions = new Map<string, WalletTransactionRecord>();
  const trxLocks = new Map<string, Record<string, any>>();
  const idempotencyLocks = new Map<string, Record<string, any>>();
  const ziniLocks = new Map<string, Record<string, any>>();
  const legacyOrders = new Map<string, { orderId: string; ownerUid: string; deliveryChargeTransactionId: string; paymentVerificationStatus: string }>();
  const auditLogs: Array<Record<string, any>> = [];
  let txChain: Promise<unknown> = Promise.resolve();

  const faults: DepositFaultState = {
    readQuotaError: false,
    writeFailureError: false,
    commitConflictError: false,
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
      throw new Error(`Firestore ${opName} failed (503): UNAVAILABLE: Service temporarily unavailable.`);
    }
    if (faults.commitConflictError) {
      throw new Error(`Firestore ${opName} failed: ABORTED: Cross-transaction contention.`);
    }
  }

  function ensureWallet(uid: string): ResellerWalletRecord {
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
      outstandingReturnChargesBdt: 0,
      totalReturnChargesBdt: 0,
      totalDeliveryRefundsBdt: 0,
      totalDepositsBdt: 0,
      currency: 'BDT',
      updatedAt: '',
    };
  }

  function computeDebtOffset(params: {
    prevAvailableBdt: number;
    prevOutstandingReturnBdt: number;
    prevTotalAdjustedBdt: number;
    prevTotalDepositsBdt: number;
    depositAmountPoisha: number;
  }) {
    const prevAvailPoisha = bdtToPoishaExact(params.prevAvailableBdt);
    const curOutPoisha = Math.max(0, bdtToPoishaExact(params.prevOutstandingReturnBdt));
    const effectiveDebtPoisha = Math.max(
      curOutPoisha,
      prevAvailPoisha < 0 ? Math.abs(prevAvailPoisha) : 0
    );
    const debtOffsetPoisha = Math.min(params.depositAmountPoisha, effectiveDebtPoisha);
    const netAddedPoisha = Math.max(0, params.depositAmountPoisha - debtOffsetPoisha);
    const nextOutPoisha = Math.max(0, curOutPoisha - debtOffsetPoisha);
    const negClearedPoisha = prevAvailPoisha < 0 ? Math.min(Math.abs(prevAvailPoisha), debtOffsetPoisha) : 0;
    const walletDeltaPoisha = negClearedPoisha + netAddedPoisha;
    return {
      debtOffsetAppliedBdt: poishaToBdtExact(debtOffsetPoisha),
      netBalanceAddedBdt: poishaToBdtExact(netAddedPoisha),
      nextAvailableBalanceBdt: poishaToBdtExact(prevAvailPoisha + walletDeltaPoisha),
      nextOutstandingReturnChargesBdt: poishaToBdtExact(nextOutPoisha),
      nextTotalAdjustedBdt: poishaToBdtExact(bdtToPoishaExact(params.prevTotalAdjustedBdt) + walletDeltaPoisha),
      nextTotalDepositsBdt: poishaToBdtExact(Math.max(0, bdtToPoishaExact(params.prevTotalDepositsBdt)) + params.depositAmountPoisha),
    };
  }

  return {
    mode: 'admin_sdk',
    supportsZiniPayServerSettlement: true,
    faults,
    seedWallet(uid, initial) {
      const base = ensureWallet(uid);
      wallets.set(uid, { ...base, ...initial, resellerUid: uid, ownerUid: uid, hasWalletDocument: true });
    },
    getWalletRaw(uid) {
      return ensureWallet(uid);
    },
    getDepositRaw(depositId) {
      const dep = deposits.get(depositId);
      return dep ? JSON.parse(JSON.stringify(dep)) : undefined;
    },
    getTransactionsForUser(uid) {
      return Array.from(transactions.values()).filter((t) => t.resellerUid === uid);
    },
    getAuditLogCount() {
      return auditLogs.length;
    },
    seedLegacyDeposit(dep) {
      const nowIso = new Date().toISOString();
      deposits.set(dep.depositId, {
        resellerUid: 'legacy-user',
        resellerName: 'Legacy User',
        resellerEmail: 'legacy@example.com',
        amountBdt: 500,
        currency: 'BDT',
        paymentMethod: 'bkash',
        senderMobile: '01700000000',
        note: '',
        status: 'verified',
        debtOffsetAppliedBdt: 0,
        netBalanceAddedBdt: 500,
        balanceAfterBdt: 500,
        adminNote: 'Legacy verified',
        processedBy: 'admin',
        ledgerTransactionId: `DEPOSIT-${dep.depositId}`,
        verifiedOrRejectedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...dep,
      });
    },
    seedLegacyOrder(order) {
      legacyOrders.set(order.orderId, order);
    },
    async getUserAccountStatus(uid) {
      assertReadAllowed('getUserAccountStatus');
      return {
        exists: true,
        accountStatus: 'active',
        name: `Reseller ${uid}`,
        email: `${uid}@example.com`,
      };
    },
    async submitManualDeposit(params: SubmitManualDepositParams): Promise<SubmitManualDepositResult> {
      return runTx(() => {
        assertWriteAllowed('submitManualDeposit');
        const nowIso = new Date().toISOString();
        const fingerprint = sha256Hex(
          `${params.resellerUid}|${params.paymentMethod}|${bdtToPoishaExact(params.amountBdt)}|${params.trxHash}|${params.senderMobile}`
        );
        if (params.idempotencyKey) {
          const idemId = buildWalletDepositIdemId('submit', params.resellerUid, params.idempotencyKey);
          const existingIdem = idempotencyLocks.get(idemId);
          if (existingIdem) {
            if (existingIdem.requestFingerprint !== fingerprint) {
              return { ok: false, statusCode: 409, errorCode: 'IDEMPOTENCY_CONFLICT', messageBn: 'একই Idempotency Key দিয়ে ভিন্ন তথ্য।' };
            }
            const prevDep = deposits.get(existingIdem.targetId);
            return { ok: true, statusCode: 200, deduplicated: true, deposit: prevDep ? JSON.parse(JSON.stringify(prevDep)) : undefined };
          }
        }

        const existingLock = trxLocks.get(params.trxLockId);
        if (existingLock && existingLock.status !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: `এই Transaction ID (${params.normalizedTrxId}) ইতিমধ্যে ব্যবহৃত হয়েছে।`,
          };
        }

        for (const dep of deposits.values()) {
          if (normalizeDepositTrxId(dep.transactionId) === params.normalizedTrxId && dep.status !== 'rejected') {
            return { ok: false, statusCode: 409, errorCode: 'LEGACY_DUPLICATE_TRANSACTION_ID', messageBn: 'লিগ্যাসি ডিপোজিটে ব্যবহৃত TrxID।' };
          }
        }
        for (const ord of legacyOrders.values()) {
          if (normalizeDepositTrxId(ord.deliveryChargeTransactionId) === params.normalizedTrxId && ord.paymentVerificationStatus !== 'rejected') {
            return { ok: false, statusCode: 409, errorCode: 'LEGACY_ORDER_DUPLICATE_TRANSACTION_ID', messageBn: 'অর্ডারে ব্যবহৃত TrxID।' };
          }
        }

        const record: WalletDepositRequestRecord = {
          depositId: params.depositId,
          resellerUid: params.resellerUid,
          resellerName: params.resellerName,
          resellerEmail: params.resellerEmail,
          amountBdt: params.amountBdt,
          currency: 'BDT',
          paymentMethod: params.paymentMethod,
          receivingNumber: params.receivingNumber,
          accountType: params.accountType,
          senderMobile: params.senderMobile,
          transactionId: params.normalizedTrxId,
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
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        deposits.set(params.depositId, record);
        trxLocks.set(params.trxLockId, {
          lockId: params.trxLockId,
          trxHash: params.trxHash,
          resellerUid: params.resellerUid,
          depositId: params.depositId,
          sourceType: 'manual_deposit',
          status: 'pending_verification',
          amountBdt: params.amountBdt,
          paymentMethod: params.paymentMethod,
        });
        if (params.idempotencyKey) {
          const idemId = buildWalletDepositIdemId('submit', params.resellerUid, params.idempotencyKey);
          idempotencyLocks.set(idemId, {
            idemId,
            scope: 'submit',
            actorUid: params.resellerUid,
            targetId: params.depositId,
            requestFingerprint: fingerprint,
          });
        }
        return { ok: true, statusCode: 201, deposit: JSON.parse(JSON.stringify(record)) };
      });
    },
    async verifyManualDepositByAdmin(params: VerifyManualDepositParams): Promise<VerifyManualDepositResult> {
      return runTx(() => {
        assertWriteAllowed('verifyManualDepositByAdmin');
        const nowIso = new Date().toISOString();
        const idemId = params.idempotencyKey
          ? buildWalletDepositIdemId('verify', params.adminUid, params.idempotencyKey)
          : '';
        if (idemId && idempotencyLocks.has(idemId)) {
          const ex = idempotencyLocks.get(idemId)!;
          if (ex.requestFingerprint !== `${params.depositId}:${params.decision}`) {
            return { ok: false, statusCode: 409, errorCode: 'IDEMPOTENCY_CONFLICT', messageBn: 'Idempotency conflict' };
          }
          return { ok: true, statusCode: 200, deduplicated: true, messageBn: 'ইতিমধ্যে প্রসেস করা হয়েছে।' };
        }

        const dep = deposits.get(params.depositId);
        if (!dep) {
          return { ok: false, statusCode: 404, errorCode: 'DEPOSIT_NOT_FOUND', messageBn: 'ডিপোজিট পাওয়া যায়নি।' };
        }
        if (dep.status !== 'pending_verification') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DEPOSIT_ALREADY_PROCESSED',
            messageBn: `এই ডিপোজিটটি ইতিমধ্যে ${dep.status} হয়েছে।`,
          };
        }

        const normalizedTrx = normalizeDepositTrxId(dep.transactionId);
        const trxHash = hashNormalizedTrxId(normalizedTrx);
        const trxLockId = buildWalletTrxLockId(trxHash);
        const ledgerTxnId = `DEPOSIT-${params.depositId}`;

        if (params.decision === 'rejected') {
          const updatedDep: WalletDepositRequestRecord = {
            ...dep,
            status: 'rejected',
            adminNote: params.adminNote || 'Rejected by admin',
            processedBy: params.adminUid,
            processedByEmail: params.adminEmail,
            verifiedOrRejectedAt: nowIso,
            updatedAt: nowIso,
          };
          deposits.set(params.depositId, updatedDep);
          const lock = trxLocks.get(trxLockId);
          if (lock && lock.depositId === params.depositId) {
            lock.status = 'rejected';
          }
          auditLogs.push({ actionType: 'wallet_deposit_rejected', targetId: params.depositId });
          if (idemId) {
            idempotencyLocks.set(idemId, { idemId, scope: 'verify', actorUid: params.adminUid, targetId: params.depositId, requestFingerprint: `${params.depositId}:rejected` });
          }
          return { ok: true, statusCode: 200, deposit: updatedDep, ledgerTransaction: null };
        }

        if (transactions.has(ledgerTxnId)) {
          return { ok: false, statusCode: 409, errorCode: 'DUPLICATE_LEDGER_ENTRY', messageBn: 'Duplicate ledger' };
        }

        const existingLock = trxLocks.get(trxLockId);
        if (existingLock && existingLock.depositId !== params.depositId && existingLock.status !== 'rejected') {
          return { ok: false, statusCode: 409, errorCode: 'DUPLICATE_TRANSACTION_ID', messageBn: 'Duplicate TrxID lock' };
        }

        for (const d of deposits.values()) {
          if (d.depositId !== params.depositId && normalizeDepositTrxId(d.transactionId) === normalizedTrx && d.status !== 'rejected') {
            return { ok: false, statusCode: 409, errorCode: 'LEGACY_DUPLICATE_TRANSACTION_ID', messageBn: 'Legacy deposit duplicate TrxID' };
          }
        }
        for (const o of legacyOrders.values()) {
          if (normalizeDepositTrxId(o.deliveryChargeTransactionId) === normalizedTrx && o.paymentVerificationStatus !== 'rejected') {
            return { ok: false, statusCode: 409, errorCode: 'LEGACY_ORDER_DUPLICATE_TRANSACTION_ID', messageBn: 'Legacy order duplicate TrxID' };
          }
        }

        const w = ensureWallet(dep.resellerUid);
        const depositPoisha = bdtToPoishaExact(dep.amountBdt);
        const calc = computeDebtOffset({
          prevAvailableBdt: w.availableBalanceBdt,
          prevOutstandingReturnBdt: w.outstandingReturnChargesBdt ?? 0,
          prevTotalAdjustedBdt: w.totalAdjustedBdt,
          prevTotalDepositsBdt: w.totalDepositsBdt ?? 0,
          depositAmountPoisha: depositPoisha,
        });

        const updatedWallet: ResellerWalletRecord = {
          ...w,
          hasWalletDocument: true,
          availableBalanceBdt: calc.nextAvailableBalanceBdt,
          outstandingReturnChargesBdt: calc.nextOutstandingReturnChargesBdt,
          totalAdjustedBdt: calc.nextTotalAdjustedBdt,
          totalDepositsBdt: calc.nextTotalDepositsBdt,
          updatedAt: nowIso,
        };
        wallets.set(dep.resellerUid, updatedWallet);

        const ledgerTxn: WalletTransactionRecord = {
          transactionId: ledgerTxnId,
          resellerUid: dep.resellerUid,
          orderId: '',
          withdrawalRequestId: '',
          type: 'wallet_deposit',
          direction: 'credit',
          amount: dep.amountBdt,
          balanceAfterBdt: calc.nextAvailableBalanceBdt,
          currency: 'BDT',
          status: 'completed',
          description: `Wallet deposit ${dep.amountBdt}`,
          processedBy: params.adminUid,
          idempotencyKey: `idem_dep_${params.depositId}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        transactions.set(ledgerTxnId, ledgerTxn);

        const updatedDep: WalletDepositRequestRecord = {
          ...dep,
          status: 'verified',
          debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
          netBalanceAddedBdt: calc.netBalanceAddedBdt,
          balanceAfterBdt: calc.nextAvailableBalanceBdt,
          adminNote: params.adminNote || 'Verified',
          processedBy: params.adminUid,
          processedByEmail: params.adminEmail,
          ledgerTransactionId: ledgerTxnId,
          verifiedOrRejectedAt: nowIso,
          updatedAt: nowIso,
        };
        deposits.set(params.depositId, updatedDep);

        trxLocks.set(trxLockId, {
          lockId: trxLockId,
          trxHash,
          resellerUid: dep.resellerUid,
          depositId: params.depositId,
          sourceType: 'manual_deposit',
          status: 'verified',
          amountBdt: dep.amountBdt,
          paymentMethod: dep.paymentMethod,
        });

        auditLogs.push({ actionType: 'wallet_deposit_verified', targetId: params.depositId });
        if (idemId) {
          idempotencyLocks.set(idemId, { idemId, scope: 'verify', actorUid: params.adminUid, targetId: params.depositId, requestFingerprint: `${params.depositId}:verified` });
        }

        return { ok: true, statusCode: 200, deposit: updatedDep, wallet: updatedWallet, ledgerTransaction: ledgerTxn };
      });
    },
    async adjustResellerWalletByAdmin(params: AdjustResellerWalletParams): Promise<AdjustResellerWalletResult> {
      return runTx(() => {
        assertWriteAllowed('adjustResellerWalletByAdmin');
        const nowIso = new Date().toISOString();
        const idemId = buildWalletDepositIdemId('adjust', params.resellerUid, params.idempotencyKey);
        const fingerprint = sha256Hex(`${params.resellerUid}|${params.direction}|${bdtToPoishaExact(params.amountBdt)}|${params.reason}`);
        if (idempotencyLocks.has(idemId)) {
          const ex = idempotencyLocks.get(idemId)!;
          if (ex.requestFingerprint !== fingerprint) {
            return { ok: false, statusCode: 409, errorCode: 'IDEMPOTENCY_CONFLICT', messageBn: 'Idempotency conflict' };
          }
          const curW = ensureWallet(params.resellerUid);
          const curTxn = transactions.get(ex.targetId);
          return { ok: true, statusCode: 200, deduplicated: true, wallet: curW, ledgerTransaction: curTxn };
        }

        if (transactions.has(params.transactionId)) {
          return { ok: false, statusCode: 409, errorCode: 'DUPLICATE_LEDGER_ENTRY', messageBn: 'Duplicate ledger entry' };
        }

        const w = ensureWallet(params.resellerUid);
        const curAvailPoisha = bdtToPoishaExact(w.availableBalanceBdt);
        const amtPoisha = bdtToPoishaExact(params.amountBdt);
        if (params.direction === 'debit' && curAvailPoisha < amtPoisha) {
          return {
            ok: false,
            statusCode: 400,
            errorCode: 'INSUFFICIENT_WALLET_BALANCE',
            messageBn: `রিসেলারের পর্যাপ্ত ব্যালেন্স নেই (বর্তমান: ৳${w.availableBalanceBdt}, কর্তন: ৳${params.amountBdt})।`,
          };
        }

        const nextAvailBdt = poishaToBdtExact(
          params.direction === 'credit' ? curAvailPoisha + amtPoisha : curAvailPoisha - amtPoisha
        );
        const nextAdjBdt = poishaToBdtExact(
          bdtToPoishaExact(w.totalAdjustedBdt) + (params.direction === 'credit' ? amtPoisha : -amtPoisha)
        );

        const updatedWallet: ResellerWalletRecord = {
          ...w,
          hasWalletDocument: true,
          availableBalanceBdt: nextAvailBdt,
          totalAdjustedBdt: nextAdjBdt,
          updatedAt: nowIso,
        };
        wallets.set(params.resellerUid, updatedWallet);

        const ledgerTxn: WalletTransactionRecord = {
          transactionId: params.transactionId,
          resellerUid: params.resellerUid,
          orderId: '',
          withdrawalRequestId: '',
          type: 'admin_manual_adjustment',
          direction: params.direction,
          amount: params.amountBdt,
          balanceAfterBdt: nextAvailBdt,
          currency: 'BDT',
          status: 'completed',
          description: `Admin adj (${params.direction}): ${params.reason}`,
          processedBy: params.adminUid,
          idempotencyKey: `idem_${params.transactionId}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        transactions.set(params.transactionId, ledgerTxn);
        idempotencyLocks.set(idemId, {
          idemId,
          scope: 'adjust',
          actorUid: params.resellerUid,
          targetId: params.transactionId,
          requestFingerprint: fingerprint,
        });
        auditLogs.push({ actionType: 'wallet_adjusted', targetId: params.resellerUid });
        return { ok: true, statusCode: 200, wallet: updatedWallet, ledgerTransaction: ledgerTxn };
      });
    },
    async settleVerifiedZiniPayWalletDeposit(
      params: SettleZiniPayWalletDepositParams
    ): Promise<SettleZiniPayWalletDepositResult> {
      return runTx(() => {
        assertWriteAllowed('settleVerifiedZiniPayWalletDeposit');
        const nowIso = new Date().toISOString();
        const lockId = buildZiniPaySettlementLockId(params.invoiceId);
        const ledgerTxId = `TXN-ZINI-${sha256Hex(params.invoiceId).slice(0, 20).toUpperCase()}`;

        if (ziniLocks.has(lockId) || transactions.has(ledgerTxId)) {
          return {
            ok: true,
            statusCode: 200,
            alreadySettled: true,
            deposit: deposits.get(params.depositId),
            wallet: ensureWallet(params.resellerUid),
            ledgerTransaction: transactions.get(ledgerTxId),
            messageBn: 'Already settled idempotently.',
          };
        }

        const normalizedTrx = normalizeDepositTrxId(params.verifiedTransactionId);
        const trxHash = hashNormalizedTrxId(normalizedTrx);
        const trxLockId = buildWalletTrxLockId(trxHash);
        const existingTrxLock = trxLocks.get(trxLockId);
        if (existingTrxLock && existingTrxLock.status !== 'rejected') {
          return {
            ok: false,
            statusCode: 409,
            errorCode: 'DUPLICATE_TRANSACTION_ID',
            messageBn: 'Gateway TrxID ইতিমধ্যে ব্যবহৃত হয়েছে।',
          };
        }

        const w = ensureWallet(params.resellerUid);
        const calc = computeDebtOffset({
          prevAvailableBdt: w.availableBalanceBdt,
          prevOutstandingReturnBdt: w.outstandingReturnChargesBdt ?? 0,
          prevTotalAdjustedBdt: w.totalAdjustedBdt,
          prevTotalDepositsBdt: w.totalDepositsBdt ?? 0,
          depositAmountPoisha: bdtToPoishaExact(params.amountBdt),
        });

        const updatedWallet: ResellerWalletRecord = {
          ...w,
          hasWalletDocument: true,
          availableBalanceBdt: calc.nextAvailableBalanceBdt,
          outstandingReturnChargesBdt: calc.nextOutstandingReturnChargesBdt,
          totalAdjustedBdt: calc.nextTotalAdjustedBdt,
          totalDepositsBdt: calc.nextTotalDepositsBdt,
          updatedAt: nowIso,
        };
        wallets.set(params.resellerUid, updatedWallet);

        const depRecord: WalletDepositRequestRecord = {
          depositId: params.depositId,
          resellerUid: params.resellerUid,
          resellerName: params.resellerName,
          resellerEmail: params.resellerEmail,
          amountBdt: params.amountBdt,
          currency: 'BDT',
          paymentMethod: 'zinipay',
          receivingNumber: 'ZiniPay Gateway',
          accountType: 'merchant',
          senderMobile: params.paymentMethod.toUpperCase(),
          transactionId: normalizedTrx,
          note: params.purpose,
          status: 'verified',
          debtOffsetAppliedBdt: calc.debtOffsetAppliedBdt,
          netBalanceAddedBdt: calc.netBalanceAddedBdt,
          balanceAfterBdt: calc.nextAvailableBalanceBdt,
          adminNote: `Verified via ZiniPay (${params.invoiceId})`,
          processedBy: 'zinipay_server_verifier',
          processedByEmail: 'system@zinipay.com',
          ledgerTransactionId: ledgerTxId,
          verifiedOrRejectedAt: nowIso,
          zinipayInvoiceId: params.invoiceId,
          zinipayTransactionId: normalizedTrx,
          zinipayPaymentMethod: params.paymentMethod,
          zinipayVerifiedAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        deposits.set(params.depositId, depRecord);

        const ledgerTxn: WalletTransactionRecord = {
          transactionId: ledgerTxId,
          resellerUid: params.resellerUid,
          orderId: '',
          withdrawalRequestId: params.depositId,
          type: 'wallet_deposit',
          direction: 'credit',
          amount: params.amountBdt,
          balanceAfterBdt: calc.nextAvailableBalanceBdt,
          currency: 'BDT',
          status: 'completed',
          description: `ZiniPay Deposit ${params.amountBdt}`,
          processedBy: 'zinipay_gateway',
          idempotencyKey: `zinipay_${params.invoiceId}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        transactions.set(ledgerTxId, ledgerTxn);
        ziniLocks.set(lockId, {
          lockId,
          invoiceId: params.invoiceId,
          resellerUid: params.resellerUid,
          depositId: params.depositId,
          ledgerTransactionId: ledgerTxId,
          amountBdt: params.amountBdt,
          status: 'settled',
          settledAt: nowIso,
        });
        trxLocks.set(trxLockId, {
          lockId: trxLockId,
          trxHash,
          resellerUid: params.resellerUid,
          depositId: params.depositId,
          sourceType: 'zinipay_deposit',
          status: 'verified',
          amountBdt: params.amountBdt,
          paymentMethod: 'zinipay',
          invoiceId: params.invoiceId,
        });

        return {
          ok: true,
          statusCode: 200,
          alreadySettled: false,
          deposit: depRecord,
          wallet: updatedWallet,
          ledgerTransaction: ledgerTxn,
        };
      });
    },
  };
}

async function fetchJson(baseUrl: string, pathname: string, init?: RequestInit) {
  const res = await fetch(`${baseUrl}${pathname}`, init);
  const text = await res.text();
  let body: any = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { rawText: text };
  }
  return { status: res.status, headers: res.headers, body };
}

function seedToken(token: string, uid: string, email: string) {
  const hash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  verifiedTokenCache.set(hash, {
    uid,
    email,
    emailVerified: true,
    expiresAtSec: Math.floor(Date.now() / 1000) + 300,
    isTestSeeded: true,
  });
}

async function runTests() {
  console.log('\n=======================================================================');
  console.log('AL FATIHA PHASE 1 — DEPOSIT, WALLET & DEPOSIT BALANCE SECURITY TEST SUITE');
  console.log('=======================================================================\n');

  const ZINIPAY_STATE_FILE = path.join(process.cwd(), '.aistudio', 'zinipay-gateway-state.json');
  const hadExistingZiniFile = fs.existsSync(ZINIPAY_STATE_FILE);
  const existingZiniContent = hadExistingZiniFile ? fs.readFileSync(ZINIPAY_STATE_FILE, 'utf8') : null;

  const backend = createSharedAuthoritativeDepositBackend();
  const sharedZinipayStore = createSharedMemoryZiniPayInvoiceStore();
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-dep-a-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-dep-b-'));

  const ADMIN_UID = 'admin-super-001';
  const ADMIN_EMAIL = 'smhasibur01324@gmail.com';
  const ADMIN_TOKEN = 'test-admin-token-001';
  const RESELLER_A_UID = 'reseller-alpha-101';
  const RESELLER_A_TOKEN = 'test-reseller-alpha-token-101';
  const RESELLER_B_UID = 'reseller-beta-202';
  const RESELLER_B_TOKEN = 'test-reseller-beta-token-202';

  seedToken(ADMIN_TOKEN, ADMIN_UID, ADMIN_EMAIL);
  seedToken(RESELLER_A_TOKEN, RESELLER_A_UID, 'alpha@example.com');
  seedToken(RESELLER_B_TOKEN, RESELLER_B_UID, 'beta@example.com');

  const allowedAdminDocs = new Map<string, { uid: string; email: string }>();
  allowedAdminDocs.set(ADMIN_UID, { uid: ADMIN_UID, email: ADMIN_EMAIL });

  const srvA = await startServer({
    port: 0,
    skipVite: true,
    rechargeStateDir: dirA,
    walletDepositBackend: backend,
    zinipayInvoiceStore: sharedZinipayStore,
    lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
  });
  let srvB = await startServer({
    port: 0,
    skipVite: true,
    rechargeStateDir: dirB,
    walletDepositBackend: backend,
    zinipayInvoiceStore: sharedZinipayStore,
    lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
  });

  const closeServerInstance = (inst: { server: import('http').Server }) =>
    new Promise<void>((resolve) => inst.server.close(() => resolve()));

  const urlA = `http://127.0.0.1:${(srvA.server.address() as any).port}`;
  let urlB = `http://127.0.0.1:${(srvB.server.address() as any).port}`;

  // Intercept outgoing external ZiniPay verify calls only
  const prevVaultMasterKey = process.env.VAULT_MASTER_KEY;
  process.env.VAULT_MASTER_KEY = 'test-phase1-vault-master-key-32-chars';
  const originalFetch = globalThis.fetch;
  let mockZiniPayVerifyResponder: ((invoiceId: string) => { status: number; body: any }) | null = null;
  let mockZiniPayCreateSeq = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr === 'https://api.zinipay.com/v1/payment/verify' && mockZiniPayVerifyResponder) {
      let reqInvoiceId = '';
      try {
        const parsed = JSON.parse(String(init?.body || '{}'));
        reqInvoiceId = String(parsed.invoice_id || '');
      } catch {
        reqInvoiceId = '';
      }
      const mockRes = mockZiniPayVerifyResponder(reqInvoiceId);
      return new Response(JSON.stringify(mockRes.body), {
        status: mockRes.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (urlStr === 'https://api.zinipay.com/v1/payment/create') {
      mockZiniPayCreateSeq += 1;
      const mockInvId = `ZINI-LIVE-MOCK-INV-${9900 + mockZiniPayCreateSeq}`;
      return new Response(
        JSON.stringify({
          status: true,
          invoice_id: mockInvId,
          payment_url: `https://checkout.zinipay.com/pay/${mockInvId}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const passedTests: string[] = [];
  try {
    // -----------------------------------------------------------------------
    // TEST 1: Cross-account same TrxID reject
    // -----------------------------------------------------------------------
    const subA1 = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 500,
        paymentMethod: 'bkash',
        receivingNumber: '01700001111',
        accountType: 'personal',
        senderMobile: '01711111111',
        transactionId: 'BKS99887766',
        note: 'First deposit from Alpha',
        resellerName: 'Alpha',
        resellerEmail: 'alpha@example.com',
        idempotencyKey: 'sub-a-1',
      }),
    });
    assert.strictEqual(subA1.status, 201);
    assert.strictEqual(subA1.body.ok, true);
    const depositIdA1 = subA1.body.deposit.depositId;

    const subBCross = await fetchJson(urlB, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 500,
        paymentMethod: 'bkash',
        receivingNumber: '01700001111',
        accountType: 'personal',
        senderMobile: '01822222222',
        transactionId: ' bks 9988-7766 '.replace('-', ''), // Normalized spacing/case variation -> BKS99887766
        note: 'Cross account reuse attempt',
        resellerName: 'Beta',
        resellerEmail: 'beta@example.com',
        idempotencyKey: 'sub-b-cross-1',
      }),
    });
    assert.strictEqual(subBCross.status, 409);
    assert.strictEqual(subBCross.body.errorCode, 'DUPLICATE_TRANSACTION_ID');
    passedTests.push('Test 1: Cross-account same TrxID reject');
    console.log('[PASS] Test 1: Cross-account same TrxID reject');

    // -----------------------------------------------------------------------
    // TEST 2: Same-account duplicate TrxID reject
    // -----------------------------------------------------------------------
    const subASameDup = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 500,
        paymentMethod: 'bkash',
        receivingNumber: '01700001111',
        accountType: 'personal',
        senderMobile: '01711111111',
        transactionId: 'bks99887766',
        note: 'Same account duplicate',
        resellerName: 'Alpha',
        resellerEmail: 'alpha@example.com',
        idempotencyKey: 'sub-a-dup-2',
      }),
    });
    assert.strictEqual(subASameDup.status, 409);
    assert.strictEqual(subASameDup.body.errorCode, 'DUPLICATE_TRANSACTION_ID');
    passedTests.push('Test 2: Same-account duplicate TrxID reject');
    console.log('[PASS] Test 2: Same-account duplicate TrxID reject');

    // Also verify rejected TrxID can be legitimately resubmitted & legacy collision works
    backend.seedLegacyDeposit({ depositId: 'DEP-LEGACY-1', transactionId: 'LEG777888', resellerUid: 'legacy-u-1' });
    const subLegacyDup = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 300,
        paymentMethod: 'nagad',
        receivingNumber: '01700001111',
        senderMobile: '01711111111',
        transactionId: 'LEG777888',
        idempotencyKey: 'sub-legacy-dup',
      }),
    });
    assert.strictEqual(subLegacyDup.status, 409);

    // -----------------------------------------------------------------------
    // TEST 3: Duplicate Admin approve (cannot double credit) + Debt-Offset + Deposit Balance
    // -----------------------------------------------------------------------
    // Seed Reseller A with debt -100 & outstandingReturnChargesBdt 100
    backend.seedWallet(RESELLER_A_UID, {
      availableBalanceBdt: -100,
      outstandingReturnChargesBdt: 100,
      totalAdjustedBdt: -100,
      totalDepositsBdt: 0,
    });

    const approve1 = await fetchJson(urlA, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        depositId: depositIdA1,
        decision: 'verified',
        adminNote: 'TrxID verified',
        idempotencyKey: 'adm-verify-a1-first',
      }),
    });
    assert.strictEqual(approve1.status, 200);
    assert.strictEqual(approve1.body.ok, true);
    // -100 + 500 deposit = +400 available, 100 debt offset, totalDepositsBdt = 500
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 400);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).outstandingReturnChargesBdt, 0);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalDepositsBdt, 500);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalAdjustedBdt, 400);

    // Duplicate Admin approve with a DIFFERENT idempotency key -> must reject 409 with zero double credit!
    const approveDupDiffKey = await fetchJson(urlB, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        depositId: depositIdA1,
        decision: 'verified',
        adminNote: 'Second click',
        idempotencyKey: 'adm-verify-a1-second',
      }),
    });
    assert.strictEqual(approveDupDiffKey.status, 409);
    assert.strictEqual(approveDupDiffKey.body.errorCode, 'DEPOSIT_ALREADY_PROCESSED');
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 400);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalDepositsBdt, 500);
    passedTests.push('Test 3: Duplicate Admin approve blocked (zero double credit) + Debt-Offset & Deposit Balance verified');
    console.log('[PASS] Test 3: Duplicate Admin approve blocked & Deposit Balance accurate');

    // -----------------------------------------------------------------------
    // TEST 4: Unauthorized client wallet credit attempt blocked (firestore.rules + client service)
    // -----------------------------------------------------------------------
    const rulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    const adminSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/adminService.ts'), 'utf8');
    assert(!rulesSrc.includes('zinipayLastSettledInvoiceId' + '\n'), 'Obsolete self-credit checks');
    assert(!rulesSrc.includes("Action 4: Reseller settles server-verified ZiniPay"), 'ZiniPay Action 4 client self-credit rule MUST be removed');
    assert(!rulesSrc.includes("Action 4: Server-verified ZiniPay wallet deposit"), 'ZiniPay Action 4 ledger create rule MUST be removed');
    assert(!rulesSrc.includes("incoming().paymentMethod == 'zinipay' &&"), 'ZiniPay walletDeposits create bypass MUST be removed');
    assert(!rulesSrc.includes('First-time wallet creation via atomic verified ZiniPay deposit'), 'ZiniPay resellerWallets create bypass MUST be removed');
    assert(rulesSrc.includes('lastOrderPaymentTxnId'), 'Action 2 MUST require lastOrderPaymentTxnId');
    assert(!adminSvcSrc.includes("TXN-ZINI-"), 'Client adminService MUST NOT run TXN-ZINI client Firestore writes');
    assert(!adminSvcSrc.includes("processedBy: 'zinipay_gateway'"), 'Client adminService MUST NOT forge processedBy: zinipay_gateway ledger docs');
    // Unauthenticated API attempt blocked (401)
    const unauthSubmit = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountBdt: 500, paymentMethod: 'bkash', receivingNumber: '017', senderMobile: '01711111111', transactionId: 'UNAUTH123' }),
    });
    assert.strictEqual(unauthSubmit.status, 401);
    passedTests.push('Test 4: Unauthorized client wallet credit paths removed in firestore.rules, client code, and unauthenticated APIs');
    console.log('[PASS] Test 4: Unauthorized client wallet credit blocked');

    // -----------------------------------------------------------------------
    // TEST 5: Fake ZiniPay paymentStatus: "verified" / non-COMPLETED / sandbox blocked
    // -----------------------------------------------------------------------
    // Step 5a: Default state (Sandbox / no Live key) blocks wallet_deposit invoice creation & settlement fail-closed
    const pubBefore = await fetchJson(urlA, '/api/zinipay/public-config');
    assert.strictEqual(pubBefore.status, 200);
    assert.strictEqual(pubBefore.body.config.walletAutoSettlementAvailable, false);

    const createSbxWalletDep = await fetchJson(urlA, '/api/zinipay/create-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        purpose: 'wallet_deposit',
        userId: RESELLER_A_UID,
        userName: 'Alpha',
        userEmail: 'alpha@example.com',
        depositAmountBdt: 250,
      }),
    });
    assert.strictEqual(createSbxWalletDep.status, 400);
    assert.strictEqual(createSbxWalletDep.body.errorCode, 'ZINIPAY_WALLET_SETTLEMENT_DISABLED');

    const settleSbxAttempt = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: 'ZINI-SBX-FAKE9999' }),
    });
    assert.strictEqual(settleSbxAttempt.status, 400);
    assert.strictEqual(settleSbxAttempt.body.errorCode, 'SANDBOX_INVOICE_FORBIDDEN');

    // Now configure Live Mode temporarily (and restore ZiniPay file in finally!) to test upstream Live API verification security
    const enableLiveRes = await fetchJson(urlA, '/api/admin/zinipay/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        enabled: true,
        mode: 'live',
        apiKey: 'LIVE_ZINI_TEST_SECRET_KEY_12345',
        enabledMethods: ['bkash', 'nagad'],
      }),
    });
    assert.strictEqual(enableLiveRes.status, 200);
    const enableLiveResB = await fetchJson(urlB, '/api/admin/zinipay/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        enabled: true,
        mode: 'live',
        apiKey: 'LIVE_ZINI_TEST_SECRET_KEY_12345',
        enabledMethods: ['bkash', 'nagad'],
      }),
    });
    assert.strictEqual(enableLiveResB.status, 200);

    // Create a live invoice on server for ৳300 by Reseller A
    const createLiveDep = await fetchJson(urlA, '/api/zinipay/create-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        purpose: 'wallet_deposit',
        userId: RESELLER_A_UID,
        userName: 'Alpha',
        userEmail: 'alpha@example.com',
        depositAmountBdt: 300,
      }),
    });
    assert.strictEqual(createLiveDep.status, 200);
    const liveInvId = createLiveDep.body.invoiceId;
    assert(liveInvId && !liveInvId.startsWith('ZINI-SBX-'));

    // Upstream returns non-COMPLETED status: "verified" (fake status) -> MUST block!
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'verified', // NOT 'COMPLETED'!
        invoice_id: invoiceId,
        amount: 300,
        currency: 'BDT',
        transaction_id: 'ZINIFAKESTATUS1',
        payment_method: 'bkash',
      },
    });
    const fakeStatusRes = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId, paymentStatus: 'verified' }),
    });
    assert.strictEqual(fakeStatusRes.status, 400);
    assert.strictEqual(fakeStatusRes.body.errorCode, 'ZINIPAY_NOT_COMPLETED');
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 400);
    passedTests.push('Test 5: Fake ZiniPay paymentStatus:"verified" & Sandbox auto-credit blocked');
    console.log('[PASS] Test 5: Fake ZiniPay paymentStatus & Sandbox blocked');

    // -----------------------------------------------------------------------
    // TEST 6: Forged zinipaySettlementSignature blocked
    // -----------------------------------------------------------------------
    // Even if client sends forged signature and tries to call mark-settled or verify-and-settle with tampered invoice,
    // verify-and-settle ignores client signatures and checks upstream ZiniPay server + marks settled ONLY server-side,
    // while mark-settled refuses wallet_deposit from client when unsettled or non-COMPLETED!
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'PENDING',
        invoice_id: invoiceId,
        amount: 300,
        currency: 'BDT',
        transaction_id: 'ZINIPENDING1',
      },
    });
    const forgedSigAttempt = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({
        invoice_id: liveInvId,
        zinipaySettlementSignature: 'f'.repeat(64),
        amountBdt: 999999,
      }),
    });
    assert.strictEqual(forgedSigAttempt.status, 400);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 400);
    // Also verify Reseller B cannot settle Reseller A's invoice (FORBIDDEN_INVOICE_OWNER)
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'COMPLETED',
        invoice_id: invoiceId,
        amount: 300,
        currency: 'BDT',
        transaction_id: 'ZINITRXOWN1',
        payment_method: 'bkash',
      },
    });
    const crossOwnerSettle = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId }),
    });
    assert.strictEqual(crossOwnerSettle.status, 403);
    assert.strictEqual(crossOwnerSettle.body.errorCode, 'FORBIDDEN_INVOICE_OWNER');
    passedTests.push('Test 6: Forged zinipaySettlementSignature & cross-owner settlement blocked');
    console.log('[PASS] Test 6: Forged zinipaySettlementSignature blocked');

    // -----------------------------------------------------------------------
    // TEST 7: ZiniPay wrong amount mismatch blocked
    // -----------------------------------------------------------------------
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'COMPLETED',
        invoice_id: invoiceId,
        amount: 10, // Server expected 300!
        currency: 'BDT',
        transaction_id: 'ZINITRXMISMATCH1',
        payment_method: 'bkash',
      },
    });
    const mismatchRes = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId }),
    });
    assert.strictEqual(mismatchRes.status, 400);
    assert.strictEqual(mismatchRes.body.errorCode, 'AMOUNT_MISMATCH');
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 400);
    passedTests.push('Test 7: ZiniPay wrong amount mismatch blocked');
    console.log('[PASS] Test 7: ZiniPay wrong amount mismatch blocked');

    // -----------------------------------------------------------------------
    // TEST 8: Duplicate ZiniPay invoice settlement blocked (exactly-once credit)
    // -----------------------------------------------------------------------
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'COMPLETED',
        invoice_id: invoiceId,
        amount: 300,
        currency: 'BDT',
        transaction_id: 'ZINILIVETRX300',
        payment_method: 'bkash',
        metadata: {
          userId: RESELLER_A_UID,
          purpose: 'wallet_deposit',
          expectedAmountBdt: 300,
        },
      },
    });
    const ziniSettle1 = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId }),
    });
    assert.strictEqual(ziniSettle1.status, 200);
    assert.strictEqual(ziniSettle1.body.ok, true);
    assert.strictEqual(ziniSettle1.body.alreadySettled, false);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 700); // 400 + 300
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalDepositsBdt, 800); // 500 + 300

    // Replay same invoice on instance B -> idempotent alreadySettled: true, ZERO extra credit!
    const ziniSettleDup = await fetchJson(urlB, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId }),
    });
    assert.strictEqual(ziniSettleDup.status, 200);
    assert.strictEqual(ziniSettleDup.body.alreadySettled, true);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 700);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalDepositsBdt, 800);
    passedTests.push('Test 8: Duplicate ZiniPay invoice settlement blocked (exactly-once credit)');
    console.log('[PASS] Test 8: Duplicate ZiniPay invoice settlement blocked');

    // -----------------------------------------------------------------------
    // TEST 9: Wallet debit exceeding availableBalanceBdt < amount blocked
    // -----------------------------------------------------------------------
    const overdraftRes = await fetchJson(urlA, '/api/admin/wallet/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        resellerUid: RESELLER_A_UID,
        amountBdt: 750, // Available is 700!
        direction: 'debit',
        reason: 'Overdraft test check',
        idempotencyKey: 'adj-overdraft-1',
      }),
    });
    assert.strictEqual(overdraftRes.status, 400);
    assert.strictEqual(overdraftRes.body.errorCode, 'INSUFFICIENT_WALLET_BALANCE');
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 700);
    passedTests.push('Test 9: Wallet debit exceeding availableBalanceBdt < amount blocked');
    console.log('[PASS] Test 9: Overdraft debit > availableBalanceBdt blocked');

    // -----------------------------------------------------------------------
    // TEST 10: Duplicate idempotency key wallet credit blocked
    // -----------------------------------------------------------------------
    const adjCredit1 = await fetchJson(urlA, '/api/admin/wallet/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        resellerUid: RESELLER_A_UID,
        amountBdt: 150,
        direction: 'credit',
        reason: 'Valid bonus adjustment',
        idempotencyKey: 'adj-credit-idem-shared',
      }),
    });
    assert.strictEqual(adjCredit1.status, 200);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 850);
    // Deposit Balance must NOT change on admin manual adjustment!
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).totalDepositsBdt, 800);

    const adjCreditReplay = await fetchJson(urlB, '/api/admin/wallet/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        resellerUid: RESELLER_A_UID,
        amountBdt: 150,
        direction: 'credit',
        reason: 'Valid bonus adjustment',
        idempotencyKey: 'adj-credit-idem-shared',
      }),
    });
    assert.strictEqual(adjCreditReplay.status, 200);
    assert.strictEqual(adjCreditReplay.body.deduplicated, true);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 850);

    // Same idempotencyKey with mismatched payload -> 409 IDEMPOTENCY_CONFLICT
    const adjCreditConflict = await fetchJson(urlB, '/api/admin/wallet/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        resellerUid: RESELLER_A_UID,
        amountBdt: 500,
        direction: 'credit',
        reason: 'Tampered replay',
        idempotencyKey: 'adj-credit-idem-shared',
      }),
    });
    assert.strictEqual(adjCreditConflict.status, 409);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 850);
    passedTests.push('Test 10: Duplicate idempotency key wallet credit blocked (deduplicated + conflict rejected)');
    console.log('[PASS] Test 10: Duplicate idempotency key wallet credit blocked');

    // -----------------------------------------------------------------------
    // TEST 11: Firestore read failure / Quota 429 fail-closed
    // -----------------------------------------------------------------------
    backend.faults.readQuotaError = true;
    const quotaSubmitRes = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 200,
        paymentMethod: 'nagad',
        receivingNumber: '01700001111',
        senderMobile: '01822222222',
        transactionId: 'QUOTA429TEST1',
        idempotencyKey: 'quota-429-submit',
      }),
    });
    assert.strictEqual(quotaSubmitRes.status, 429);
    assert.strictEqual(quotaSubmitRes.body.ok, false);
    assert.strictEqual(quotaSubmitRes.body.errorCode, 'FIRESTORE_QUOTA_EXCEEDED');
    backend.faults.readQuotaError = false;
    passedTests.push('Test 11: Firestore read failure / Quota 429 fail-closed');
    console.log('[PASS] Test 11: Firestore Read Quota 429 fail-closed');

    // -----------------------------------------------------------------------
    // TEST 12: Firestore write / commit failure 503 fail-closed
    // -----------------------------------------------------------------------
    // Submit valid deposit by Reseller B first
    const subBValid = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 600,
        paymentMethod: 'nagad',
        receivingNumber: '01700001111',
        senderMobile: '01822222222',
        transactionId: 'NGD600BETA1',
        idempotencyKey: 'sub-b-valid-600',
      }),
    });
    assert.strictEqual(subBValid.status, 201);
    const depIdBValid = subBValid.body.deposit.depositId;

    backend.faults.writeFailureError = true;
    const writeFailVerify = await fetchJson(urlA, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        depositId: depIdBValid,
        decision: 'verified',
        adminNote: 'Should fail closed on 503',
        idempotencyKey: 'verify-b-503-test',
      }),
    });
    assert.strictEqual(writeFailVerify.status, 503);
    assert.strictEqual(writeFailVerify.body.ok, false);
    // Verify deposit stays pending_verification and Reseller B balance stays 0!
    assert.strictEqual(backend.getDepositRaw(depIdBValid)?.status, 'pending_verification');
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 0);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).totalDepositsBdt, 0);
    backend.faults.writeFailureError = false;
    passedTests.push('Test 12: Firestore write/commit failure 503 fail-closed (no partial credit)');
    console.log('[PASS] Test 12: Firestore write failure 503 fail-closed');

    // Also validate RestTokenWalletDepositBackend constructor & invalid token fail-closed behavior
    const restTokenBackend = new RestTokenWalletDepositBackend({
      projectId: 'imagined-garden-1ggh3',
      databaseId: 'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f',
      idToken: 'invalid-test-jwt',
    });
    assert.strictEqual(restTokenBackend.supportsZiniPayServerSettlement, false);

    // -----------------------------------------------------------------------
    // TEST 13: Cloud Run restart (fresh instance re-reading persisted Firestore state) safe
    // -----------------------------------------------------------------------
    // Approve Reseller B's deposit on Instance B, then shut down Instance B and boot fresh Instance B2 sharing same persisted backend
    const approveB = await fetchJson(urlB, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        depositId: depIdBValid,
        decision: 'verified',
        adminNote: 'Approved before restart',
        idempotencyKey: 'verify-b-restart-key',
      }),
    });
    assert.strictEqual(approveB.status, 200);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 600);

    await closeServerInstance(srvB);
    const dirB2 = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-dep-b2-'));
    srvB = await startServer({
      port: 0,
      skipVite: true,
      rechargeStateDir: dirB2,
      walletDepositBackend: backend,
      zinipayInvoiceStore: sharedZinipayStore,
      lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
    });
    urlB = `http://127.0.0.1:${(srvB.server.address() as any).port}`;

    // Retry same verify & same ZiniPay invoice against fresh restarted instance B2
    const postRestartVerify = await fetchJson(urlB, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({
        depositId: depIdBValid,
        decision: 'verified',
        adminNote: 'Approved before restart',
        idempotencyKey: 'verify-b-restart-key',
      }),
    });
    assert.strictEqual(postRestartVerify.status, 200);
    assert.strictEqual(postRestartVerify.body.deduplicated, true);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 600);

    const postRestartZini = await fetchJson(urlB, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ invoice_id: liveInvId }),
    });
    assert.strictEqual(postRestartZini.status, 200);
    assert.strictEqual(postRestartZini.body.alreadySettled, true);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 850);
    fs.rmSync(dirB2, { recursive: true, force: true });
    passedTests.push('Test 13: Cloud Run restart safe (replays against fresh instance never double credit)');
    console.log('[PASS] Test 13: Cloud Run restart safety verified');

    // -----------------------------------------------------------------------
    // TEST 14: Concurrent / multi-instance parallel deposit approve + debit/credit safe
    // -----------------------------------------------------------------------
    const subParallel = await fetchJson(urlA, '/api/wallet/deposits/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({
        amountBdt: 400,
        paymentMethod: 'rocket',
        receivingNumber: '01700001111',
        senderMobile: '01822222222',
        transactionId: 'RKT400PAR1',
        idempotencyKey: 'sub-b-parallel-400',
      }),
    });
    assert.strictEqual(subParallel.status, 201);
    const depParallelId = subParallel.body.deposit.depositId;

    // Fire 3 concurrent admin approve requests across Instance A & Instance B with DIFFERENT keys
    const [p1, p2, p3] = await Promise.all([
      fetchJson(urlA, '/api/admin/wallet/deposits/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({ depositId: depParallelId, decision: 'verified', idempotencyKey: 'par-1' }),
      }),
      fetchJson(urlB, '/api/admin/wallet/deposits/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({ depositId: depParallelId, decision: 'verified', idempotencyKey: 'par-2' }),
      }),
      fetchJson(urlA, '/api/admin/wallet/deposits/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({ depositId: depParallelId, decision: 'verified', idempotencyKey: 'par-3' }),
      }),
    ]);
    const okApprovals = [p1, p2, p3].filter((r) => r.status === 200 && r.body.ok === true);
    const blockedApprovals = [p1, p2, p3].filter((r) => r.status === 409);
    assert.strictEqual(okApprovals.length, 1, 'Exactly ONE concurrent admin approve may succeed');
    assert.strictEqual(blockedApprovals.length, 2, 'The other two concurrent approves must return 409');
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 1000); // 600 + 400
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).totalDepositsBdt, 1000);

    // Concurrent debit race on ৳1000 balance: two ৳700 debits -> only 1 may succeed!
    const [d1, d2] = await Promise.all([
      fetchJson(urlA, '/api/admin/wallet/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({ resellerUid: RESELLER_B_UID, amountBdt: 700, direction: 'debit', reason: 'Concurrent race 1', idempotencyKey: 'deb-par-1' }),
      }),
      fetchJson(urlB, '/api/admin/wallet/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ADMIN_TOKEN}` },
        body: JSON.stringify({ resellerUid: RESELLER_B_UID, amountBdt: 700, direction: 'debit', reason: 'Concurrent race 2', idempotencyKey: 'deb-par-2' }),
      }),
    ]);
    assert.strictEqual([d1, d2].filter((r) => r.status === 200).length, 1);
    assert.strictEqual([d1, d2].filter((r) => r.status === 400 && r.body.errorCode === 'INSUFFICIENT_WALLET_BALANCE').length, 1);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 300);
    // Deposit Balance (totalDepositsBdt) MUST remain 1000 across admin debit adjustment!
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).totalDepositsBdt, 1000);
    passedTests.push('Test 14: Multi-instance concurrent deposit approve & concurrent debit/credit race safe');
    console.log('[PASS] Test 14: Concurrent multi-instance safety verified');

    // -----------------------------------------------------------------------
    // TEST 15: Unauthorized non-admin user trying admin endpoints rejected (403)
    // -----------------------------------------------------------------------
    const nonAdminVerify = await fetchJson(urlA, '/api/admin/wallet/deposits/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ depositId: depParallelId, decision: 'verified', idempotencyKey: 'non-adm-1' }),
    });
    assert.strictEqual(nonAdminVerify.status, 403);

    const nonAdminAdjust = await fetchJson(urlA, '/api/admin/wallet/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
      body: JSON.stringify({ resellerUid: RESELLER_A_UID, amountBdt: 99999, direction: 'credit', reason: 'Self mint attack', idempotencyKey: 'non-adm-adj-1' }),
    });
    assert.strictEqual(nonAdminAdjust.status, 403);
    assert.strictEqual(backend.getWalletRaw(RESELLER_A_UID).availableBalanceBdt, 850);
    passedTests.push('Test 15: Unauthorized non-admin user calling admin verify/adjust rejected (403)');
    console.log('[PASS] Test 15: Non-admin access to admin endpoints rejected (403)');

    // -----------------------------------------------------------------------
    // TEST 16: Multi-instance ZiniPay invoice persistence & webhook/mark-settled safety
    // -----------------------------------------------------------------------
    // Create a fresh Live invoice on Instance A, then verify & settle exclusively on Instance B!
    const createInvMulti = await fetchJson(urlA, '/api/zinipay/create-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({
        purpose: 'wallet_deposit',
        userId: RESELLER_B_UID,
        userName: 'Beta',
        userEmail: 'beta@example.com',
        depositAmountBdt: 250,
      }),
    });
    assert.strictEqual(createInvMulti.status, 200);
    const multiInvId = createInvMulti.body.invoiceId;
    assert(sharedZinipayStore.getRawInvoice(multiInvId), 'Invoice must exist in shared Firestore store');

    // Local disk file must NOT persist operational invoices
    if (fs.existsSync(ZINIPAY_STATE_FILE)) {
      const diskZini = JSON.parse(fs.readFileSync(ZINIPAY_STATE_FILE, 'utf8'));
      assert.strictEqual(Object.keys(diskZini.invoices || {}).length, 0, 'Local JSON file must keep invoices empty');
    }

    // Verify invoice from Instance B (different instance than creator srvA)
    mockZiniPayVerifyResponder = (invoiceId) => ({
      status: 200,
      body: {
        status: 'COMPLETED',
        invoice_id: invoiceId,
        amount: 250,
        currency: 'BDT',
        transaction_id: 'ZINIMULTITRX250',
        payment_method: 'nagad',
        metadata: {
          userId: RESELLER_B_UID,
          purpose: 'wallet_deposit',
          expectedAmountBdt: 250,
        },
      },
    });
    const verifyOnB = await fetchJson(urlB, '/api/zinipay/verify-invoice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(verifyOnB.status, 200);
    assert.strictEqual(verifyOnB.body.verified, true);
    assert.strictEqual(verifyOnB.body.status, 'COMPLETED');

    // Client mark-settled MUST block wallet_deposit even when COMPLETED (403)
    const blockClientMark = await fetchJson(urlB, '/api/zinipay/mark-settled', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(blockClientMark.status, 403);
    assert.strictEqual(blockClientMark.body.errorCode, 'FORBIDDEN_WALLET_SETTLEMENT');

    // Webhook hit on Instance B then Instance A -> tracks atomic webhookEventsCount & idempotentDuplicate
    const hookB = await fetchJson(urlB, '/api/zinipay/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(hookB.status, 200);
    assert.strictEqual(hookB.body.webhookEventsCount, 1);

    const hookA = await fetchJson(urlA, '/api/zinipay/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(hookA.status, 200);
    assert.strictEqual(hookA.body.webhookEventsCount, 2);
    assert.strictEqual(hookA.body.idempotentDuplicate, true);

    // Settle on Instance B (300 + 250 = 550), then replay on Instance A -> zero double credit!
    const settleMultiB = await fetchJson(urlB, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(settleMultiB.status, 200);
    assert.strictEqual(settleMultiB.body.alreadySettled, false);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 550);

    const settleMultiReplayA = await fetchJson(urlA, '/api/zinipay/verify-and-settle-deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_B_TOKEN}` },
      body: JSON.stringify({ invoice_id: multiInvId }),
    });
    assert.strictEqual(settleMultiReplayA.status, 200);
    assert.strictEqual(settleMultiReplayA.body.alreadySettled, true);
    assert.strictEqual(backend.getWalletRaw(RESELLER_B_UID).availableBalanceBdt, 550);
    assert.strictEqual(sharedZinipayStore.getRawInvoice(multiInvId)?.settledInFirestore, true);
    passedTests.push('Test 16: Multi-instance ZiniPay invoice persistence, webhook & atomic settlement safe');
    console.log('[PASS] Test 16: Multi-instance ZiniPay invoice safety verified');

    // -----------------------------------------------------------------------
    // TEST 17: Cloud Run K_SERVICE=true with PERMISSION_DENIED must fail CLOSED
    // -----------------------------------------------------------------------
    const prevKService = process.env.K_SERVICE;
    const dirIam = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-iam-'));
    let srvIamFail: Awaited<ReturnType<typeof startServer>> | null = null;
    let srvIamOk: Awaited<ReturnType<typeof startServer>> | null = null;
    try {
      process.env.K_SERVICE = 'true';
      srvIamFail = await startServer({
        port: 0,
        skipVite: true,
        rechargeStateDir: dirIam,
        probeAdminFirestoreAccess: async () => {
          const err: any = new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.');
          err.code = 7;
          throw err;
        },
        lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
      });
      const urlIamFail = `http://127.0.0.1:${(srvIamFail.server.address() as any).port}`;

      // Even with K_SERVICE=true, probe failed with PERMISSION_DENIED -> MUST return false!
      assert.strictEqual(srvIamFail.hasDirectAdminFirestoreAccess(), false);
      assert.strictEqual(srvIamFail.getAdminFirestoreAccessDiagnostics().reasonCode, 'PERMISSION_DENIED');

      const healthFail = await fetchJson(urlIamFail, '/api/health');
      assert.strictEqual(healthFail.status, 200);
      assert.strictEqual(healthFail.body.adminFirestoreReady, false);
      assert.strictEqual(healthFail.body.adminFirestoreReason, 'PERMISSION_DENIED');

      const pubFail = await fetchJson(urlIamFail, '/api/zinipay/public-config');
      assert.strictEqual(pubFail.status, 200);
      assert.strictEqual(pubFail.body.config.walletAutoSettlementAvailable, false);

      // Settlement & webhook MUST fail closed (503), never faking Admin access
      const settleBlocked = await fetchJson(urlIamFail, '/api/zinipay/verify-and-settle-deposit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
        body: JSON.stringify({ invoice_id: 'ZINI-LIVE-ANY-01' }),
      });
      assert.strictEqual(settleBlocked.status, 503);
      assert.strictEqual(settleBlocked.body.errorCode, 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE');

      const webhookBlocked = await fetchJson(urlIamFail, '/api/zinipay/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoice_id: 'ZINI-LIVE-ANY-01' }),
      });
      assert.strictEqual(webhookBlocked.status, 503);
      assert.strictEqual(webhookBlocked.body.errorCode, 'ZINIPAY_SERVER_STORE_UNAVAILABLE');

      // When probe actually succeeds -> Admin access enabled cleanly
      srvIamOk = await startServer({
        port: 0,
        skipVite: true,
        rechargeStateDir: dirIam,
        probeAdminFirestoreAccess: async () => true,
        lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
      });
      const urlIamOk = `http://127.0.0.1:${(srvIamOk.server.address() as any).port}`;
      assert.strictEqual(srvIamOk.hasDirectAdminFirestoreAccess(), true);
      const healthOk = await fetchJson(urlIamOk, '/api/health');
      assert.strictEqual(healthOk.body.adminFirestoreReady, true);
      const pubOk = await fetchJson(urlIamOk, '/api/zinipay/public-config');
      assert.strictEqual(pubOk.body.config.walletAutoSettlementAvailable, true);
    } finally {
      if (prevKService === undefined) delete process.env.K_SERVICE;
      else process.env.K_SERVICE = prevKService;
      if (srvIamFail) await closeServerInstance(srvIamFail);
      if (srvIamOk) await closeServerInstance(srvIamOk);
      fs.rmSync(dirIam, { recursive: true, force: true });
    }
    passedTests.push('Test 17: Cloud Run K_SERVICE=true with PERMISSION_DENIED fails closed (503) & never falsifies Admin SDK');
    console.log('[PASS] Test 17: Cloud Run IAM read probe fail-closed verified');

    // -----------------------------------------------------------------------
    // TEST 18: Real HTTP Firestore REST v1 ReadWrite Transactions + ABORTED retry + rollback
    // -----------------------------------------------------------------------
    const restDocs = new Map<string, Record<string, any>>();
    const activeRestTxs = new Map<string, { rolledBack: boolean; committed: boolean }>();
    const restCallLog: string[] = [];
    let restTxCounter = 0;
    const restFaults = { abortedCommitsRemaining: 0, commit503Remaining: 0 };

    const mockFirestoreRestServer = http.createServer(async (req, res) => {
      const reqUrl = String(req.url || '');
      let rawBody = '';
      for await (const chunk of req) {
        rawBody += chunk.toString('utf8');
      }
      const parsedBody = rawBody ? (JSON.parse(rawBody) as Record<string, any>) : {};
      const sendJson = (status: number, data: any) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };

      const encodeDoc = (docKey: string, fieldsObj: Record<string, any>) => {
        const encodedFields: Record<string, any> = {};
        for (const [k, v] of Object.entries(fieldsObj)) {
          if (v !== undefined) encodedFields[k] = encodeRestFieldValue(v);
        }
        return {
          name: `projects/imagined-garden-1ggh3/databases/(default)/documents/${docKey}`,
          fields: encodedFields,
          updateTime: new Date().toISOString(),
        };
      };

      if (reqUrl.endsWith('/documents:beginTransaction')) {
        restCallLog.push('beginTransaction');
        const txToken = `tx-token-${++restTxCounter}`;
        activeRestTxs.set(txToken, { rolledBack: false, committed: false });
        return sendJson(200, { transaction: txToken });
      }
      if (reqUrl.endsWith('/documents:rollback')) {
        restCallLog.push('rollback');
        const txToken = String(parsedBody.transaction || '');
        const entry = activeRestTxs.get(txToken);
        if (entry) entry.rolledBack = true;
        return sendJson(200, {});
      }
      if (reqUrl.endsWith('/documents:batchGet')) {
        restCallLog.push('batchGet');
        assert(parsedBody.transaction, 'batchGet inside REST transaction must carry transaction token');
        const docPaths = Array.isArray(parsedBody.documents) ? parsedBody.documents : [];
        const rows = docPaths.map((p: string) => {
          const marker = '/documents/';
          const key = p.slice(p.indexOf(marker) + marker.length);
          const stored = restDocs.get(key);
          return stored ? { found: encodeDoc(key, stored) } : { missing: p };
        });
        return sendJson(200, rows);
      }
      if (reqUrl.endsWith('/documents:runQuery')) {
        restCallLog.push('runQuery');
        const sq = (parsedBody.structuredQuery || {}) as any;
        const collectionId = String(sq.from?.[0]?.collectionId || '');
        const results: any[] = [];
        for (const [key, data] of restDocs.entries()) {
          if (key.startsWith(`${collectionId}/`)) {
            results.push({ document: encodeDoc(key, data) });
          }
        }
        return sendJson(200, results.length > 0 ? results : [{}]);
      }
      if (reqUrl.endsWith('/documents:commit')) {
        restCallLog.push('commit');
        assert(parsedBody.transaction, 'commit inside REST transaction must carry transaction token');
        if (restFaults.abortedCommitsRemaining > 0) {
          restFaults.abortedCommitsRemaining -= 1;
          return sendJson(409, {
            error: { code: 409, status: 'ABORTED', message: 'Simulated contention ABORTED' },
          });
        }
        if (restFaults.commit503Remaining > 0) {
          restFaults.commit503Remaining -= 1;
          return sendJson(503, {
            error: { code: 503, status: 'UNAVAILABLE', message: 'Simulated commit 503' },
          });
        }
        const writes = Array.isArray(parsedBody.writes) ? parsedBody.writes : [];
        for (const w of writes) {
          const name = String(w?.update?.name || '');
          const marker = '/documents/';
          const key = name.slice(name.indexOf(marker) + marker.length);
          const decoded = decodeRestDocument({ name, fields: w?.update?.fields || {} });
          delete decoded.__docId;
          if (Array.isArray(w?.updateTransforms)) {
            for (const tr of w.updateTransforms) {
              if (tr?.setToServerValue === 'REQUEST_TIME' && tr?.fieldPath) {
                decoded[tr.fieldPath] = new Date().toISOString();
              }
            }
          }
          if (Array.isArray(w?.updateMask?.fieldPaths)) {
            const merged = { ...(restDocs.get(key) || {}), ...decoded };
            restDocs.set(key, merged);
          } else {
            restDocs.set(key, decoded);
          }
        }
        return sendJson(200, { writeResults: writes.map(() => ({ updateTime: new Date().toISOString() })) });
      }
      const docsPrefix = '/documents/';
      const docIdx = reqUrl.indexOf(docsPrefix);
      if (req.method === 'GET' && docIdx >= 0) {
        const cleanKey = decodeURIComponent(reqUrl.slice(docIdx + docsPrefix.length).split('?')[0]);
        const stored = restDocs.get(cleanKey);
        if (!stored) return sendJson(404, { error: { status: 'NOT_FOUND' } });
        return sendJson(200, encodeDoc(cleanKey, stored));
      }
      return sendJson(404, { error: { status: 'NOT_FOUND' } });
    });

    await new Promise<void>((resolve) => mockFirestoreRestServer.listen(0, '127.0.0.1', resolve));
    const mockRestPort = (mockFirestoreRestServer.address() as any).port;
    const prevEmuHost = process.env.FIRESTORE_EMULATOR_HOST;
    process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${mockRestPort}`;
    try {
      const restWalletBackend = new RestTokenWalletDepositBackend({
        projectId: 'imagined-garden-1ggh3',
        databaseId: '(default)',
        idToken: 'rest-admin-jwt-token',
      });
      const restTrxId = 'RESTTX1001';
      const restTrxHash = hashNormalizedTrxId(restTrxId);
      const restSub = await restWalletBackend.submitManualDeposit({
        depositId: 'DEP-REST-101',
        resellerUid: 'rest-reseller-1',
        resellerName: 'Rest User',
        resellerEmail: 'rest@example.com',
        amountBdt: 400,
        paymentMethod: 'bkash',
        receivingNumber: '01700001111',
        accountType: 'personal',
        senderMobile: '01755555555',
        normalizedTrxId: restTrxId,
        trxHash: restTrxHash,
        trxLockId: buildWalletTrxLockId(restTrxHash),
        note: 'REST tx submit test',
        idempotencyKey: 'rest-sub-1',
      });
      assert.strictEqual(restSub.statusCode, 201);
      assert(restCallLog.includes('beginTransaction'));
      assert(restCallLog.includes('batchGet'));
      assert(restCallLog.includes('commit'));

      // Verify deposit with 2 ABORTED conflicts -> retries, rolls back first 2, commits 3rd cleanly (400 once!)
      restFaults.abortedCommitsRemaining = 2;
      const rollbacksBefore = restCallLog.filter((c) => c === 'rollback').length;
      const restVerify = await restWalletBackend.verifyManualDepositByAdmin({
        depositId: 'DEP-REST-101',
        decision: 'verified',
        adminUid: ADMIN_UID,
        adminEmail: ADMIN_EMAIL,
        adminNote: 'REST ABORTED retry verify',
        idempotencyKey: 'rest-ver-1',
      });
      assert.strictEqual(restVerify.statusCode, 200);
      assert.strictEqual(restDocs.get('resellerWallets/rest-reseller-1')?.availableBalanceBdt, 400);
      assert.strictEqual(restDocs.get('resellerWallets/rest-reseller-1')?.totalDepositsBdt, 400);
      assert.strictEqual(
        restCallLog.filter((c) => c === 'rollback').length - rollbacksBefore,
        2,
        'Both aborted REST tx attempts must issue rollback'
      );

      // Permanent ABORTED exhaustion (>4 attempts) MUST roll back and throw cleanly without mutating wallet
      restFaults.abortedCommitsRemaining = 10;
      await assert.rejects(
        () =>
          restWalletBackend.adjustResellerWalletByAdmin({
            resellerUid: 'rest-reseller-1',
            amountBdt: 50,
            direction: 'credit',
            reason: 'Exhaust retries test',
            adminUid: ADMIN_UID,
            adminEmail: ADMIN_EMAIL,
            transactionId: 'ADJ-REST-EXH-1',
            idempotencyKey: 'rest-adj-exh-1',
          }),
        /ABORTED/i
      );
      assert.strictEqual(restDocs.get('resellerWallets/rest-reseller-1')?.availableBalanceBdt, 400);
      restFaults.abortedCommitsRemaining = 0;

      // Commit 503 failure -> rollback + fail closed
      restFaults.commit503Remaining = 1;
      await assert.rejects(
        () =>
          restWalletBackend.adjustResellerWalletByAdmin({
            resellerUid: 'rest-reseller-1',
            amountBdt: 100,
            direction: 'debit',
            reason: '503 rollback check',
            adminUid: ADMIN_UID,
            adminEmail: ADMIN_EMAIL,
            transactionId: 'ADJ-REST-503-1',
            idempotencyKey: 'rest-adj-503-1',
          }),
        /UNAVAILABLE|HTTP_503/i
      );
      assert.strictEqual(restDocs.get('resellerWallets/rest-reseller-1')?.availableBalanceBdt, 400);
      restFaults.commit503Remaining = 0;

      // Also validate RestTokenZiniPayInvoiceStore HTTP ReadWrite TX lifecycle
      // 18A: Admin-authorized REST TX succeeds cleanly
      const restInvoiceStoreAdmin = new RestTokenZiniPayInvoiceStore({
        projectId: 'imagined-garden-1ggh3',
        databaseId: '(default)',
        idToken: 'rest-admin-jwt-token',
        allowServerAuthoritativeMutations: true,
      });
      await restInvoiceStoreAdmin.saveNewInvoice({
        invoiceId: 'ZINI-REST-TX-01',
        paymentRef: 'ZPREF-REST-01',
        userId: 'rest-reseller-1',
        userName: 'Rest User',
        userEmail: 'rest@example.com',
        purpose: 'full_100',
        orderId: 'ORD-REST-1',
        amountBdt: 750,
        status: 'PENDING',
        mode: 'live',
        paymentUrl: 'https://checkout.zinipay.com/ZINI-REST-TX-01',
        metadata: {
          paymentRef: 'ZPREF-REST-01',
          userId: 'rest-reseller-1',
          userEmail: 'rest@example.com',
          userName: 'Rest User',
          purpose: 'full_100',
          orderId: 'ORD-REST-1',
          expectedAmountBdt: 750,
        },
        settledInFirestore: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      const recAfter = await restInvoiceStoreAdmin.recordVerificationResult('ZINI-REST-TX-01', (cur) => ({
        ...cur,
        status: 'COMPLETED',
        transactionId: 'ZTX-REST-01',
      }));
      assert.strictEqual(recAfter?.status, 'COMPLETED');
      const settledRest = await restInvoiceStoreAdmin.markSettledAtomic('ZINI-REST-TX-01', {
        nowIso: new Date().toISOString(),
      });
      assert.strictEqual(settledRest.found, true);
      assert.strictEqual(settledRest.alreadySettled, false);
      assert.strictEqual(settledRest.invoice?.settledInFirestore, true);

      // 18B: Default non-admin RestTokenZiniPayInvoiceStore MUST fail closed on wallet invoice create and all server-authoritative mutations
      const restInvoiceStoreNonAdmin = new RestTokenZiniPayInvoiceStore({
        projectId: 'imagined-garden-1ggh3',
        databaseId: '(default)',
        idToken: 'rest-reseller-jwt-token',
      });
      assert.strictEqual(restInvoiceStoreNonAdmin.supportsServerAuthoritativeMutations, false);
      await assert.rejects(
        () =>
          restInvoiceStoreNonAdmin.saveNewInvoice({
            invoiceId: 'ZINI-REST-WALLET-BLOCKED',
            paymentRef: 'ZPREF-REST-W1',
            userId: 'rest-reseller-1',
            userName: 'Rest User',
            userEmail: 'rest@example.com',
            purpose: 'wallet_deposit',
            amountBdt: 500,
            status: 'PENDING',
            mode: 'live',
            paymentUrl: 'https://checkout.zinipay.com/ZINI-REST-WALLET-BLOCKED',
            metadata: {
              paymentRef: 'ZPREF-REST-W1',
              userId: 'rest-reseller-1',
              userEmail: 'rest@example.com',
              userName: 'Rest User',
              purpose: 'wallet_deposit',
              expectedAmountBdt: 500,
            },
            settledInFirestore: false,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }),
        /PERMISSION_DENIED/i
      );
      await assert.rejects(
        () => restInvoiceStoreNonAdmin.recordVerificationResult('ZINI-REST-TX-01', (cur) => cur),
        /PERMISSION_DENIED/i
      );
      await assert.rejects(
        () => restInvoiceStoreNonAdmin.markSettledAtomic('ZINI-REST-TX-01', { nowIso: new Date().toISOString() }),
        /PERMISSION_DENIED/i
      );
      await assert.rejects(
        () => restInvoiceStoreNonAdmin.incrementWebhookAndRead('ZINI-REST-TX-01'),
        /PERMISSION_DENIED/i
      );
      await assert.rejects(
        () => restInvoiceStoreNonAdmin.cancelIfPendingAtomic('ZINI-REST-TX-01', new Date().toISOString()),
        /PERMISSION_DENIED/i
      );
    } finally {
      if (prevEmuHost === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
      else process.env.FIRESTORE_EMULATOR_HOST = prevEmuHost;
      await new Promise<void>((resolve) => mockFirestoreRestServer.close(() => resolve()));
    }
    passedTests.push('Test 18: REST v1 ReadWrite TX (admin TX retry/rollback + non-admin ZiniPay fail-closed) verified');
    console.log('[PASS] Test 18: REST v1 ReadWrite transaction lifecycle verified');

    // -----------------------------------------------------------------------
    // TEST 19: Firestore indexes, rules, and blueprint schema audit verification
    // -----------------------------------------------------------------------
    const indexesJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firestore.indexes.json'), 'utf8'));
    const firebaseJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase.json'), 'utf8'));
    const blueprintJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-blueprint.json'), 'utf8'));
    const updatedRulesSrc = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    assert.strictEqual(firebaseJson.firestore?.indexes, 'firestore.indexes.json');
    assert(Array.isArray(indexesJson.indexes) && indexesJson.indexes.length >= 8);
    assert(updatedRulesSrc.includes('match /zinipayInvoices/{invoiceId}'));
    assert(updatedRulesSrc.includes('function isValidZiniPayInvoice('));
    assert(updatedRulesSrc.includes("incoming().diff(existing()).affectedKeys().hasOnly(["));
    assert(updatedRulesSrc.includes("'preferredMethod'"));
    assert(updatedRulesSrc.includes('incoming().metadata == existing().metadata'));
    assert(updatedRulesSrc.includes('incoming().status == existing().status'));
    assert(updatedRulesSrc.includes('incoming().settledInFirestore == existing().settledInFirestore'));
    assert(!updatedRulesSrc.includes("existing().status == 'COMPLETED' &&"));
    assert(Boolean(blueprintJson.entities?.ZiniPayInvoice));
    assert(Boolean(blueprintJson.firestore?.['/zinipayInvoices/{invoiceId}']));
    passedTests.push('Test 19: Firestore composite indexes, hardened zinipayInvoices rules & blueprint schema validated');
    console.log('[PASS] Test 19: Indexes, rules & blueprint schema validated');

    // -----------------------------------------------------------------------
    // TEST 20: ZiniPay HTTP endpoints fail closed when Admin SDK is unavailable & REST fallback used
    // -----------------------------------------------------------------------
    const ziniRulesStart = updatedRulesSrc.indexOf('match /zinipayInvoices/{invoiceId}');
    const ziniRulesEnd = updatedRulesSrc.indexOf('match /withdrawalRequests/{requestId}');
    assert(ziniRulesStart > 0 && ziniRulesEnd > ziniRulesStart);
    const ziniRuleBlock = updatedRulesSrc.slice(ziniRulesStart, ziniRulesEnd);
    assert(
      ziniRuleBlock.includes("!(incoming().purpose in ['wallet_deposit', 'outstanding_repayment'])"),
      'Non-admin users must not create wallet_deposit/outstanding_repayment ZiniPay invoices directly'
    );
    assert(
      ziniRuleBlock.includes('allow delete: if false;'),
      'zinipayInvoices deletion must remain strictly forbidden'
    );

    const restServerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alfatiha-zini-rest-'));
    const restFallbackMockDocs = new Map<string, Record<string, any>>([
      [
        'zinipayInvoices/ZINI-LIVE-REST-SEC-01',
        {
          invoiceId: 'ZINI-LIVE-REST-SEC-01',
          paymentRef: 'ZPREF-SEC-01',
          userId: RESELLER_A_UID,
          userName: 'Alpha',
          userEmail: 'alpha@example.com',
          purpose: 'full_100',
          orderId: 'ORD-SEC-01',
          amountBdt: 500,
          status: 'PENDING',
          mode: 'live',
          paymentUrl: 'https://checkout.zinipay.com/ZINI-LIVE-REST-SEC-01',
          metadata: {
            paymentRef: 'ZPREF-SEC-01',
            userId: RESELLER_A_UID,
            userName: 'Alpha',
            userEmail: 'alpha@example.com',
            purpose: 'full_100',
            orderId: 'ORD-SEC-01',
            expectedAmountBdt: 500,
          },
          settledInFirestore: false,
          webhookEventsCount: 0,
          verificationCount: 0,
          createdAt: '2026-11-18T00:00:00.000Z',
          updatedAt: '2026-11-18T00:00:00.000Z',
        },
      ],
    ]);
    const mockZiniRestServer = http.createServer(async (req, res) => {
      const reqUrl = String(req.url || '');
      const marker = '/documents/';
      const idx = reqUrl.indexOf(marker);
      const sendJson = (status: number, body: any) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.method === 'GET' && idx >= 0) {
        const cleanKey = decodeURIComponent(reqUrl.slice(idx + marker.length).split('?')[0]);
        const stored = restFallbackMockDocs.get(cleanKey);
        if (!stored) return sendJson(404, { error: { status: 'NOT_FOUND' } });
        const encodedFields: Record<string, any> = {};
        for (const [k, v] of Object.entries(stored)) {
          if (v !== undefined) encodedFields[k] = encodeRestFieldValue(v);
        }
        return sendJson(200, {
          name: `projects/imagined-garden-1ggh3/databases/(default)/documents/${cleanKey}`,
          fields: encodedFields,
          updateTime: new Date().toISOString(),
        });
      }
      return sendJson(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Forbidden in REST fallback' } });
    });
    await new Promise<void>((resolve) => mockZiniRestServer.listen(0, '127.0.0.1', resolve));
    const mockZiniRestPort = (mockZiniRestServer.address() as any).port;
    const prevEmuHost20 = process.env.FIRESTORE_EMULATOR_HOST;
    process.env.FIRESTORE_EMULATOR_HOST = `127.0.0.1:${mockZiniRestPort}`;
    let srvNoAdmin: Awaited<ReturnType<typeof startServer>> | null = null;
    try {
      srvNoAdmin = await startServer({
        port: 0,
        skipVite: true,
        rechargeStateDir: restServerDir,
        probeAdminFirestoreAccess: async () => false,
        lookupAdminsDoc: async (uid) => allowedAdminDocs.get(uid) ?? null,
      });
      const urlNoAdmin = `http://127.0.0.1:${(srvNoAdmin.server.address() as any).port}`;

      // Non-admin user calling verify-invoice or mark-settled when Admin SDK is unavailable MUST fail closed (503)
      const verifyFailClosed = await fetchJson(urlNoAdmin, '/api/zinipay/verify-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
        body: JSON.stringify({ invoice_id: 'ZINI-LIVE-REST-SEC-01' }),
      });
      assert.strictEqual(verifyFailClosed.status, 503);
      assert.strictEqual(verifyFailClosed.body.ok, false);
      assert.strictEqual(verifyFailClosed.body.verified, false);
      assert.strictEqual(verifyFailClosed.body.status, 'UNAVAILABLE');

      const markFailClosed = await fetchJson(urlNoAdmin, '/api/zinipay/mark-settled', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
        body: JSON.stringify({ invoice_id: 'ZINI-LIVE-REST-SEC-01' }),
      });
      assert.strictEqual(markFailClosed.status, 503);
      assert.strictEqual(markFailClosed.body.ok, false);
      assert.strictEqual(markFailClosed.body.errorCode, 'ZINIPAY_SERVER_SETTLEMENT_UNAVAILABLE');

      // Non-admin user attempting to create wallet_deposit invoice via API must ALSO be blocked (400/503, never 200)
      const createWalletNoAdmin = await fetchJson(urlNoAdmin, '/api/zinipay/create-invoice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESELLER_A_TOKEN}` },
        body: JSON.stringify({
          purpose: 'wallet_deposit',
          userId: RESELLER_A_UID,
          userName: 'Alpha',
          userEmail: 'alpha@example.com',
          depositAmountBdt: 500,
        }),
      });
      assert.strictEqual(createWalletNoAdmin.status, 400);
      assert.strictEqual(createWalletNoAdmin.body.ok, false);
      assert.strictEqual(createWalletNoAdmin.body.errorCode, 'ZINIPAY_WALLET_SETTLEMENT_DISABLED');
    } finally {
      if (prevEmuHost20 === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
      else process.env.FIRESTORE_EMULATOR_HOST = prevEmuHost20;
      if (srvNoAdmin) await closeServerInstance(srvNoAdmin);
      await new Promise<void>((resolve) => mockZiniRestServer.close(() => resolve()));
      fs.rmSync(restServerDir, { recursive: true, force: true });
    }
    passedTests.push('Test 20: ZiniPay REST fallback fail-closed enforcement (verify/mark-settled/wallet-create) & rules guards verified');
    console.log('[PASS] Test 20: ZiniPay REST fallback fail-closed enforcement verified');

    console.log(`\nALL ${passedTests.length}/20 SECURITY & HARDENING TESTS PASSED!\n`);
  } finally {
    if (prevVaultMasterKey === undefined) {
      delete process.env.VAULT_MASTER_KEY;
    } else {
      process.env.VAULT_MASTER_KEY = prevVaultMasterKey;
    }
    globalThis.fetch = originalFetch;
    invalidateTokenCache();
    await Promise.all([closeServerInstance(srvA), closeServerInstance(srvB)]);
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
    if (hadExistingZiniFile && existingZiniContent !== null) {
      fs.writeFileSync(ZINIPAY_STATE_FILE, existingZiniContent, 'utf8');
    } else if (!hadExistingZiniFile && fs.existsSync(ZINIPAY_STATE_FILE)) {
      fs.rmSync(ZINIPAY_STATE_FILE, { force: true });
    }
  }
}

runTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});

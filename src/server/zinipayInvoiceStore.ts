import type { Firestore } from 'firebase-admin/firestore';
import {
  decodeRestDocument,
  encodeRestFieldValue,
  extractRestErrorMessage,
  type RestBatchDocSnap,
  type RestCommitWriteSpec,
} from './walletDepositBackend.ts';

export type ZiniPayPurposeType =
  | 'delivery_charge'
  | 'partial_50'
  | 'full_100'
  | 'wallet_deposit'
  | 'outstanding_repayment'
  | 'stg_order_payment'
  | 'micro_job_post_payment';

export interface ZiniPayInvoiceMetadataSrv {
  paymentRef: string;
  userId: string;
  userEmail: string;
  userName: string;
  purpose: ZiniPayPurposeType;
  orderId?: string;
  depositId?: string;
  expectedAmountBdt: number;
  preferredMethod?: string;
}

export interface ZiniPayInvoiceRecord {
  invoiceId: string;
  paymentRef: string;
  userId: string;
  userName: string;
  userEmail: string;
  purpose: ZiniPayPurposeType;
  orderId?: string;
  depositId?: string;
  amountBdt: number;
  verifiedAmountBdt?: number;
  preferredMethod?: string;
  paymentMethod?: string;
  transactionId?: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'AMOUNT_MISMATCH';
  mode: 'sandbox' | 'live';
  paymentUrl: string;
  metadata: ZiniPayInvoiceMetadataSrv;
  verifiedAt?: string;
  settledInFirestore?: boolean;
  settledAt?: string;
  webhookEventsCount?: number;
  verificationCount?: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ZiniPayInvoiceStore {
  readonly mode: 'firestore_admin' | 'rest_token' | 'shared_memory' | 'unavailable';
  readonly supportsServerAuthoritativeMutations: boolean;
  getInvoice(invoiceId: string): Promise<ZiniPayInvoiceRecord | null>;
  saveNewInvoice(invoice: ZiniPayInvoiceRecord): Promise<void>;
  incrementWebhookAndRead(invoiceId: string): Promise<{
    found: boolean;
    invoice?: ZiniPayInvoiceRecord;
    isDuplicateCompleted: boolean;
  }>;
  recordVerificationResult(
    invoiceId: string,
    updater: (current: ZiniPayInvoiceRecord) => ZiniPayInvoiceRecord
  ): Promise<ZiniPayInvoiceRecord | null>;
  markSettledAtomic(
    invoiceId: string,
    params: {
      nowIso: string;
      transactionId?: string;
      paymentMethod?: string;
      verifiedAmountBdt?: number;
    }
  ): Promise<{
    found: boolean;
    notCompleted?: boolean;
    alreadySettled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }>;
  cancelIfPendingAtomic(
    invoiceId: string,
    nowIso: string
  ): Promise<{
    found: boolean;
    cancelled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }>;
  listRecentInvoices(limit?: number): Promise<ZiniPayInvoiceRecord[]>;
}

const VALID_PURPOSES: ReadonlySet<string> = new Set([
  'delivery_charge',
  'partial_50',
  'full_100',
  'wallet_deposit',
  'outstanding_repayment',
  'stg_order_payment',
  'micro_job_post_payment',
]);

const VALID_STATUSES: ReadonlySet<string> = new Set([
  'PENDING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'AMOUNT_MISMATCH',
]);

export function sanitizeZiniPayInvoiceForFirestore(
  inv: ZiniPayInvoiceRecord
): Record<string, any> {
  const metadata: Record<string, any> = {
    paymentRef: String(inv.metadata?.paymentRef || inv.paymentRef || '').slice(0, 128),
    userId: String(inv.metadata?.userId || inv.userId || '').slice(0, 128),
    userEmail: String(inv.metadata?.userEmail || inv.userEmail || '').slice(0, 160),
    userName: String(inv.metadata?.userName || inv.userName || 'Reseller').slice(0, 120),
    purpose: String(inv.metadata?.purpose || inv.purpose || 'wallet_deposit'),
    expectedAmountBdt: Number(inv.metadata?.expectedAmountBdt ?? inv.amountBdt ?? 0),
  };
  if (inv.metadata?.orderId) metadata.orderId = String(inv.metadata.orderId).slice(0, 128);
  if (inv.metadata?.depositId) metadata.depositId = String(inv.metadata.depositId).slice(0, 128);
  if (inv.metadata?.preferredMethod) {
    metadata.preferredMethod = String(inv.metadata.preferredMethod).slice(0, 40);
  }

  const out: Record<string, any> = {
    invoiceId: String(inv.invoiceId).slice(0, 128),
    paymentRef: String(inv.paymentRef || '').slice(0, 128),
    userId: String(inv.userId || '').slice(0, 128),
    userName: String(inv.userName || 'Reseller').slice(0, 120),
    userEmail: String(inv.userEmail || '').slice(0, 160),
    purpose: String(inv.purpose),
    amountBdt: Number(inv.amountBdt || 0),
    status: String(inv.status || 'PENDING'),
    mode: inv.mode === 'live' ? 'live' : 'sandbox',
    paymentUrl: String(inv.paymentUrl || '').slice(0, 1024),
    metadata,
    settledInFirestore: Boolean(inv.settledInFirestore),
    webhookEventsCount: Math.max(0, Math.floor(Number(inv.webhookEventsCount || 0))),
    verificationCount: Math.max(0, Math.floor(Number(inv.verificationCount || 0))),
    createdAt: String(inv.createdAt || new Date().toISOString()),
    updatedAt: String(inv.updatedAt || new Date().toISOString()),
  };

  if (inv.orderId) out.orderId = String(inv.orderId).slice(0, 128);
  if (inv.depositId) out.depositId = String(inv.depositId).slice(0, 128);
  if (typeof inv.verifiedAmountBdt === 'number' && Number.isFinite(inv.verifiedAmountBdt)) {
    out.verifiedAmountBdt = inv.verifiedAmountBdt;
  }
  if (inv.preferredMethod) out.preferredMethod = String(inv.preferredMethod).slice(0, 40);
  if (inv.paymentMethod) out.paymentMethod = String(inv.paymentMethod).slice(0, 40);
  if (inv.transactionId) out.transactionId = String(inv.transactionId).slice(0, 128);
  if (inv.verifiedAt) out.verifiedAt = String(inv.verifiedAt).slice(0, 64);
  if (inv.settledAt) out.settledAt = String(inv.settledAt).slice(0, 64);
  if (inv.lastError) out.lastError = String(inv.lastError).slice(0, 500);

  return out;
}

export function hydrateZiniPayInvoiceFromDoc(
  raw: Record<string, any> | undefined | null,
  fallbackId?: string
): ZiniPayInvoiceRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const invoiceId = String(raw.invoiceId || raw.__docId || fallbackId || '').trim();
  const userId = String(raw.userId || '').trim();
  if (!invoiceId || !userId) return null;

  const purpose = VALID_PURPOSES.has(String(raw.purpose || ''))
    ? (String(raw.purpose) as ZiniPayPurposeType)
    : 'wallet_deposit';
  const status = VALID_STATUSES.has(String(raw.status || ''))
    ? (String(raw.status) as ZiniPayInvoiceRecord['status'])
    : 'PENDING';
  const mode: 'sandbox' | 'live' = raw.mode === 'live' ? 'live' : 'sandbox';
  const amountBdt = Number(raw.amountBdt || 0);
  const rawMeta = (raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {}) as Record<string, any>;

  const record: ZiniPayInvoiceRecord = {
    invoiceId,
    paymentRef: String(raw.paymentRef || rawMeta.paymentRef || ''),
    userId,
    userName: String(raw.userName || rawMeta.userName || 'Reseller'),
    userEmail: String(raw.userEmail || rawMeta.userEmail || ''),
    purpose,
    orderId: raw.orderId ? String(raw.orderId) : rawMeta.orderId ? String(rawMeta.orderId) : undefined,
    depositId: raw.depositId ? String(raw.depositId) : rawMeta.depositId ? String(rawMeta.depositId) : undefined,
    amountBdt,
    verifiedAmountBdt:
      typeof raw.verifiedAmountBdt === 'number' && Number.isFinite(raw.verifiedAmountBdt)
        ? Number(raw.verifiedAmountBdt)
        : undefined,
    preferredMethod: raw.preferredMethod ? String(raw.preferredMethod) : undefined,
    paymentMethod: raw.paymentMethod ? String(raw.paymentMethod) : undefined,
    transactionId: raw.transactionId ? String(raw.transactionId) : undefined,
    status,
    mode,
    paymentUrl: String(raw.paymentUrl || ''),
    metadata: {
      paymentRef: String(rawMeta.paymentRef || raw.paymentRef || ''),
      userId: String(rawMeta.userId || userId),
      userEmail: String(rawMeta.userEmail || raw.userEmail || ''),
      userName: String(rawMeta.userName || raw.userName || 'Reseller'),
      purpose,
      orderId: rawMeta.orderId ? String(rawMeta.orderId) : raw.orderId ? String(raw.orderId) : undefined,
      depositId: rawMeta.depositId ? String(rawMeta.depositId) : raw.depositId ? String(raw.depositId) : undefined,
      expectedAmountBdt: Number(rawMeta.expectedAmountBdt ?? amountBdt),
      preferredMethod: rawMeta.preferredMethod ? String(rawMeta.preferredMethod) : undefined,
    },
    verifiedAt: raw.verifiedAt ? String(raw.verifiedAt) : undefined,
    settledInFirestore: Boolean(raw.settledInFirestore),
    settledAt: raw.settledAt ? String(raw.settledAt) : undefined,
    webhookEventsCount: Math.max(0, Math.floor(Number(raw.webhookEventsCount || 0))),
    verificationCount: Math.max(0, Math.floor(Number(raw.verificationCount || 0))),
    lastError: raw.lastError ? String(raw.lastError) : undefined,
    createdAt: String(raw.createdAt || new Date().toISOString()),
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
  };

  return record;
}

// ============================================================================
// 1. FIRESTORE ADMIN SDK ZINIPAY INVOICE STORE
// ============================================================================

export class FirestoreAdminZiniPayInvoiceStore implements ZiniPayInvoiceStore {
  public readonly mode = 'firestore_admin' as const;
  public readonly supportsServerAuthoritativeMutations = true;
  private readonly db: Firestore;
  private readonly collectionName = 'zinipayInvoices';

  constructor(db: Firestore) {
    this.db = db;
  }

  async getInvoice(invoiceId: string): Promise<ZiniPayInvoiceRecord | null> {
    if (!invoiceId) return null;
    const snap = await this.db.collection(this.collectionName).doc(invoiceId).get();
    if (!snap.exists) return null;
    return hydrateZiniPayInvoiceFromDoc(snap.data(), snap.id);
  }

  async saveNewInvoice(invoice: ZiniPayInvoiceRecord): Promise<void> {
    const docRef = this.db.collection(this.collectionName).doc(invoice.invoiceId);
    const payload = sanitizeZiniPayInvoiceForFirestore(invoice);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (snap.exists) {
        throw new Error('ALREADY_EXISTS: ZiniPay invoice already exists.');
      }
      tx.set(docRef, payload);
    });
  }

  async incrementWebhookAndRead(invoiceId: string): Promise<{
    found: boolean;
    invoice?: ZiniPayInvoiceRecord;
    isDuplicateCompleted: boolean;
  }> {
    const docRef = this.db.collection(this.collectionName).doc(invoiceId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = hydrateZiniPayInvoiceFromDoc(snap.data(), snap.id);
      if (!current) {
        return { found: false, isDuplicateCompleted: false };
      }
      const nextCount = (current.webhookEventsCount || 0) + 1;
      const isDuplicateCompleted = nextCount > 1 && current.status === 'COMPLETED';
      const nowIso = new Date().toISOString();
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        webhookEventsCount: nextCount,
        updatedAt: nowIso,
      };
      tx.set(docRef, sanitizeZiniPayInvoiceForFirestore(updated));
      return {
        found: true,
        invoice: updated,
        isDuplicateCompleted,
      };
    });
  }

  async recordVerificationResult(
    invoiceId: string,
    updater: (current: ZiniPayInvoiceRecord) => ZiniPayInvoiceRecord
  ): Promise<ZiniPayInvoiceRecord | null> {
    const docRef = this.db.collection(this.collectionName).doc(invoiceId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = hydrateZiniPayInvoiceFromDoc(snap.data(), snap.id);
      if (!current) return null;
      const next = updater({
        ...current,
        metadata: { ...current.metadata },
      });
      // Prevent accidental un-settlement once settled
      if (current.settledInFirestore) {
        next.settledInFirestore = true;
        next.settledAt = next.settledAt || current.settledAt;
      }
      const sanitized = sanitizeZiniPayInvoiceForFirestore(next);
      tx.set(docRef, sanitized);
      return hydrateZiniPayInvoiceFromDoc(sanitized, invoiceId);
    });
  }

  async markSettledAtomic(
    invoiceId: string,
    params: {
      nowIso: string;
      transactionId?: string;
      paymentMethod?: string;
      verifiedAmountBdt?: number;
    }
  ): Promise<{
    found: boolean;
    notCompleted?: boolean;
    alreadySettled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    const docRef = this.db.collection(this.collectionName).doc(invoiceId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = hydrateZiniPayInvoiceFromDoc(snap.data(), snap.id);
      if (!current) {
        return { found: false, alreadySettled: false };
      }
      if (current.status !== 'COMPLETED' && params.transactionId === undefined) {
        return { found: true, notCompleted: true, alreadySettled: Boolean(current.settledInFirestore), invoice: current };
      }
      const alreadySettled = Boolean(current.settledInFirestore);
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        status: 'COMPLETED',
        transactionId: params.transactionId || current.transactionId,
        paymentMethod: params.paymentMethod || current.paymentMethod,
        verifiedAmountBdt:
          typeof params.verifiedAmountBdt === 'number'
            ? params.verifiedAmountBdt
            : current.verifiedAmountBdt,
        settledInFirestore: true,
        settledAt: current.settledAt || params.nowIso,
        updatedAt: params.nowIso,
      };
      tx.set(docRef, sanitizeZiniPayInvoiceForFirestore(updated));
      return {
        found: true,
        alreadySettled,
        invoice: updated,
      };
    });
  }

  async cancelIfPendingAtomic(
    invoiceId: string,
    nowIso: string
  ): Promise<{
    found: boolean;
    cancelled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    const docRef = this.db.collection(this.collectionName).doc(invoiceId);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const current = hydrateZiniPayInvoiceFromDoc(snap.data(), snap.id);
      if (!current) {
        return { found: false, cancelled: false };
      }
      if (current.status !== 'PENDING') {
        return { found: true, cancelled: false, invoice: current };
      }
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        status: 'CANCELLED',
        updatedAt: nowIso,
      };
      tx.set(docRef, sanitizeZiniPayInvoiceForFirestore(updated));
      return {
        found: true,
        cancelled: true,
        invoice: updated,
      };
    });
  }

  async listRecentInvoices(limitCount = 100): Promise<ZiniPayInvoiceRecord[]> {
    const snap = await this.db
      .collection(this.collectionName)
      .orderBy('createdAt', 'desc')
      .limit(Math.min(200, Math.max(1, limitCount)))
      .get();
    const list: ZiniPayInvoiceRecord[] = [];
    for (const doc of snap.docs) {
      const hydrated = hydrateZiniPayInvoiceFromDoc(doc.data(), doc.id);
      if (hydrated && !hydrated.invoiceId.startsWith('ZINI-TESTSUITE-')) {
        list.push(hydrated);
      }
    }
    return list.slice(0, limitCount);
  }
}

export function createFirestoreAdminZiniPayInvoiceStore(db: Firestore): ZiniPayInvoiceStore {
  return new FirestoreAdminZiniPayInvoiceStore(db);
}

// ============================================================================
// 2. REST TOKEN ZINIPAY INVOICE STORE (v1 REST beginTransaction/batchGet/commit)
// ============================================================================

export class RestTokenZiniPayInvoiceStore implements ZiniPayInvoiceStore {
  public readonly mode = 'rest_token' as const;
  public readonly supportsServerAuthoritativeMutations: boolean;
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly apiKey: string;
  private readonly idToken: string;
  private readonly collectionName = 'zinipayInvoices';

  constructor(options: {
    projectId: string;
    databaseId: string;
    apiKey?: string;
    idToken?: string;
    allowServerAuthoritativeMutations?: boolean;
  }) {
    this.projectId = options.projectId;
    this.databaseId = options.databaseId || '(default)';
    this.apiKey = String(options.apiKey || '').trim();
    this.idToken = String(options.idToken || '').trim();
    this.supportsServerAuthoritativeMutations = Boolean(options.allowServerAuthoritativeMutations);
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

  private isRetryableAbortError(err: unknown): boolean {
    const msg = String((err as Error)?.message || err || '').toUpperCase();
    return (
      msg.includes('ABORTED') ||
      msg.includes('HTTP_409') ||
      msg.includes('FAILED_PRECONDITION') ||
      msg.includes('CONTENTION')
    );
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
      // Non-fatal cleanup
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
    const resolveKey = (fullName: string): string => {
      const marker = '/documents/';
      const idx = fullName.indexOf(marker);
      return idx >= 0 ? fullName.slice(idx + marker.length) : fullName;
    };
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.found?.name) {
          result.set(resolveKey(row.found.name), {
            exists: true,
            data: decodeRestDocument(row.found),
            updateTime: row.found.updateTime,
          });
        } else if (typeof row?.missing === 'string' && row.missing) {
          result.set(resolveKey(row.missing), { exists: false });
        }
      }
    }
    for (const t of targets) {
      const key = `${t.collectionName}/${t.docId}`;
      if (!result.has(key)) result.set(key, { exists: false });
    }
    return result;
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
      if (w.currentDocument) {
        writeObj.currentDocument = w.currentDocument;
      }
      return writeObj;
    });
    const body: Record<string, any> = { writes: formattedWrites };
    if (transaction) body.transaction = transaction;

    const res = await fetch(commitUrl, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      const err = extractRestErrorMessage(rawText, res.status);
      return { ok: false, status: res.status, errorCode: err.errorCode, errorMessage: err.message };
    }
    return { ok: true, status: res.status };
  }

  private async runRestTransaction<T>(
    fn: (tx: {
      batchGet: (targets: Array<{ collectionName: string; docId: string }>) => Promise<Map<string, RestBatchDocSnap>>;
      setWrites: (writes: RestCommitWriteSpec[]) => void;
    }) => Promise<T>,
    maxAttempts = 4
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const transaction = await this.beginTransaction();
      let stagedWrites: RestCommitWriteSpec[] = [];
      let committed = false;
      try {
        const result = await fn({
          batchGet: (targets) => this.batchGetDocuments(targets, transaction),
          setWrites: (writes) => {
            stagedWrites = writes;
          },
        });
        if (stagedWrites.length === 0) {
          await this.rollbackTransaction(transaction);
          return result;
        }
        const commitRes = await this.commitWrites(stagedWrites, transaction);
        if (!commitRes.ok) {
          throw new Error(`${commitRes.errorCode || `HTTP_${commitRes.status}`}: ${commitRes.errorMessage || 'Commit failed'}`);
        }
        committed = true;
        return result;
      } catch (err) {
        if (!committed) {
          await this.rollbackTransaction(transaction);
        }
        lastError = err;
        if (this.isRetryableAbortError(err) && attempt < maxAttempts) {
          const delayMs = 40 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 25);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
        throw err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error('ABORTED: ZiniPay REST transaction retries exhausted.');
  }

  async getInvoice(invoiceId: string): Promise<ZiniPayInvoiceRecord | null> {
    if (!invoiceId || !this.idToken) return null;
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents/${encodeURIComponent(
        this.collectionName
      )}/${encodeURIComponent(invoiceId)}`
    );
    const res = await fetch(url, {
      method: 'GET',
      headers: this.buildAuthHeaders(),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return null;
    const rawText = await res.text().catch(() => '');
    if (!res.ok) {
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const parsed = JSON.parse(rawText) as { name?: string; fields?: Record<string, any> };
    return hydrateZiniPayInvoiceFromDoc(decodeRestDocument(parsed), invoiceId);
  }

  async saveNewInvoice(invoice: ZiniPayInvoiceRecord): Promise<void> {
    if (!this.idToken) {
      throw new Error('UNAUTHENTICATED: Firebase ID Token missing for ZiniPay invoice save.');
    }
    if (!this.supportsServerAuthoritativeMutations) {
      if (invoice.purpose === 'wallet_deposit' || invoice.purpose === 'outstanding_repayment') {
        throw new Error(
          'PERMISSION_DENIED: Server Admin Firestore SDK access is required to create ZiniPay wallet settlement invoices.'
        );
      }
      if (
        invoice.status !== 'PENDING' ||
        invoice.settledInFirestore ||
        invoice.transactionId ||
        invoice.verifiedAt ||
        invoice.settledAt ||
        typeof invoice.verifiedAmountBdt === 'number' ||
        invoice.paymentMethod ||
        invoice.lastError ||
        (invoice.webhookEventsCount || 0) !== 0 ||
        (invoice.verificationCount || 0) !== 0
      ) {
        throw new Error(
          'PERMISSION_DENIED: Non-admin REST fallback cannot initialize server-authoritative invoice fields.'
        );
      }
    }
    const payload = sanitizeZiniPayInvoiceForFirestore(invoice);
    await this.runRestTransaction(async (tx) => {
      const snaps = await tx.batchGet([{ collectionName: this.collectionName, docId: invoice.invoiceId }]);
      const existing = snaps.get(`${this.collectionName}/${invoice.invoiceId}`);
      if (existing?.exists) {
        throw new Error('ALREADY_EXISTS: ZiniPay invoice already exists.');
      }
      tx.setWrites([
        {
          collectionName: this.collectionName,
          docId: invoice.invoiceId,
          fields: payload,
          currentDocument: { exists: false },
        },
      ]);
    });
  }

  async incrementWebhookAndRead(invoiceId: string): Promise<{
    found: boolean;
    invoice?: ZiniPayInvoiceRecord;
    isDuplicateCompleted: boolean;
  }> {
    if (!this.idToken || !this.supportsServerAuthoritativeMutations) {
      throw new Error('PERMISSION_DENIED: Server Admin Firestore access required for webhook invoice update.');
    }
    return this.runRestTransaction(async (tx) => {
      const snaps = await tx.batchGet([{ collectionName: this.collectionName, docId: invoiceId }]);
      const snap = snaps.get(`${this.collectionName}/${invoiceId}`);
      const current = snap?.exists ? hydrateZiniPayInvoiceFromDoc(snap.data, invoiceId) : null;
      if (!current) return { found: false, isDuplicateCompleted: false };
      const nextCount = (current.webhookEventsCount || 0) + 1;
      const isDuplicateCompleted = nextCount > 1 && current.status === 'COMPLETED';
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        webhookEventsCount: nextCount,
        updatedAt: new Date().toISOString(),
      };
      tx.setWrites([
        {
          collectionName: this.collectionName,
          docId: invoiceId,
          fields: sanitizeZiniPayInvoiceForFirestore(updated),
          currentDocument: { exists: true },
        },
      ]);
      return { found: true, invoice: updated, isDuplicateCompleted };
    });
  }

  async recordVerificationResult(
    invoiceId: string,
    updater: (current: ZiniPayInvoiceRecord) => ZiniPayInvoiceRecord
  ): Promise<ZiniPayInvoiceRecord | null> {
    if (!this.idToken) {
      throw new Error('UNAUTHENTICATED: Firebase ID Token missing for invoice verification persistence.');
    }
    if (!this.supportsServerAuthoritativeMutations) {
      throw new Error(
        'PERMISSION_DENIED: Server Admin Firestore SDK access is required for server-authoritative ZiniPay verification.'
      );
    }
    return this.runRestTransaction(async (tx) => {
      const snaps = await tx.batchGet([{ collectionName: this.collectionName, docId: invoiceId }]);
      const snap = snaps.get(`${this.collectionName}/${invoiceId}`);
      const current = snap?.exists ? hydrateZiniPayInvoiceFromDoc(snap.data, invoiceId) : null;
      if (!current) return null;
      const next = updater({
        ...current,
        metadata: { ...current.metadata },
      });
      if (current.settledInFirestore) {
        next.settledInFirestore = true;
        next.settledAt = next.settledAt || current.settledAt;
      }
      const sanitized = sanitizeZiniPayInvoiceForFirestore(next);
      tx.setWrites([
        {
          collectionName: this.collectionName,
          docId: invoiceId,
          fields: sanitized,
          currentDocument: { exists: true },
        },
      ]);
      return hydrateZiniPayInvoiceFromDoc(sanitized, invoiceId);
    });
  }

  async markSettledAtomic(
    invoiceId: string,
    params: {
      nowIso: string;
      transactionId?: string;
      paymentMethod?: string;
      verifiedAmountBdt?: number;
    }
  ): Promise<{
    found: boolean;
    notCompleted?: boolean;
    alreadySettled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    if (!this.idToken) {
      throw new Error('UNAUTHENTICATED: Firebase ID Token missing for invoice settlement lock.');
    }
    if (!this.supportsServerAuthoritativeMutations) {
      throw new Error(
        'PERMISSION_DENIED: Server Admin Firestore SDK access is required for atomic ZiniPay settlement.'
      );
    }
    return this.runRestTransaction(async (tx) => {
      const snaps = await tx.batchGet([{ collectionName: this.collectionName, docId: invoiceId }]);
      const snap = snaps.get(`${this.collectionName}/${invoiceId}`);
      const current = snap?.exists ? hydrateZiniPayInvoiceFromDoc(snap.data, invoiceId) : null;
      if (!current) return { found: false, alreadySettled: false };
      if (current.status !== 'COMPLETED' && params.transactionId === undefined) {
        return {
          found: true,
          notCompleted: true,
          alreadySettled: Boolean(current.settledInFirestore),
          invoice: current,
        };
      }
      const alreadySettled = Boolean(current.settledInFirestore);
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        status: 'COMPLETED',
        transactionId: params.transactionId || current.transactionId,
        paymentMethod: params.paymentMethod || current.paymentMethod,
        verifiedAmountBdt:
          typeof params.verifiedAmountBdt === 'number'
            ? params.verifiedAmountBdt
            : current.verifiedAmountBdt,
        settledInFirestore: true,
        settledAt: current.settledAt || params.nowIso,
        updatedAt: params.nowIso,
      };
      tx.setWrites([
        {
          collectionName: this.collectionName,
          docId: invoiceId,
          fields: sanitizeZiniPayInvoiceForFirestore(updated),
          currentDocument: { exists: true },
        },
      ]);
      return { found: true, alreadySettled, invoice: updated };
    });
  }

  async cancelIfPendingAtomic(
    invoiceId: string,
    nowIso: string
  ): Promise<{
    found: boolean;
    cancelled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    if (!this.idToken) {
      throw new Error('UNAUTHENTICATED: Firebase ID Token missing for invoice cancellation.');
    }
    if (!this.supportsServerAuthoritativeMutations) {
      throw new Error(
        'PERMISSION_DENIED: Server Admin Firestore SDK access is required for authoritative ZiniPay cancellation.'
      );
    }
    return this.runRestTransaction(async (tx) => {
      const snaps = await tx.batchGet([{ collectionName: this.collectionName, docId: invoiceId }]);
      const snap = snaps.get(`${this.collectionName}/${invoiceId}`);
      const current = snap?.exists ? hydrateZiniPayInvoiceFromDoc(snap.data, invoiceId) : null;
      if (!current) return { found: false, cancelled: false };
      if (current.status !== 'PENDING') {
        return { found: true, cancelled: false, invoice: current };
      }
      const updated: ZiniPayInvoiceRecord = {
        ...current,
        status: 'CANCELLED',
        updatedAt: nowIso,
      };
      tx.setWrites([
        {
          collectionName: this.collectionName,
          docId: invoiceId,
          fields: sanitizeZiniPayInvoiceForFirestore(updated),
          currentDocument: { exists: true },
        },
      ]);
      return { found: true, cancelled: true, invoice: updated };
    });
  }

  async listRecentInvoices(limitCount = 100): Promise<ZiniPayInvoiceRecord[]> {
    if (!this.idToken) return [];
    const url = this.appendKeyIfPublic(
      `${this.getRestBaseUrl()}/${this.getDbRoot()}/documents:runQuery`
    );
    const res = await fetch(url, {
      method: 'POST',
      headers: this.buildAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: this.collectionName }],
          orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
          limit: Math.min(200, Math.max(1, limitCount)),
        },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const rawText = await res.text().catch(() => '');
      const err = extractRestErrorMessage(rawText, res.status);
      throw new Error(`${err.errorCode}: ${err.message}`);
    }
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, any> };
    }>;
    const out: ZiniPayInvoiceRecord[] = [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row?.document) {
          const hydrated = hydrateZiniPayInvoiceFromDoc(decodeRestDocument(row.document));
          if (hydrated && !hydrated.invoiceId.startsWith('ZINI-TESTSUITE-')) {
            out.push(hydrated);
          }
        }
      }
    }
    return out.slice(0, limitCount);
  }
}

export function createRestTokenZiniPayInvoiceStore(options: {
  projectId: string;
  databaseId: string;
  apiKey?: string;
  idToken?: string;
  allowServerAuthoritativeMutations?: boolean;
}): ZiniPayInvoiceStore {
  return new RestTokenZiniPayInvoiceStore(options);
}

// ============================================================================
// 3. SHARED MEMORY ZINIPAY INVOICE STORE (For multi-instance unit tests)
// ============================================================================

export class SharedMemoryZiniPayInvoiceStore implements ZiniPayInvoiceStore {
  public readonly mode = 'shared_memory' as const;
  public readonly supportsServerAuthoritativeMutations = true;
  private readonly invoices = new Map<string, ZiniPayInvoiceRecord>();
  private txChain: Promise<unknown> = Promise.resolve();
  public faults = {
    unavailableError: false,
  };

  private async runSerialized<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.faults.unavailableError) {
      throw new Error('UNAVAILABLE: Simulated ZiniPay invoice store outage.');
    }
    let release!: () => void;
    const prev = this.txChain;
    this.txChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private clone(inv: ZiniPayInvoiceRecord): ZiniPayInvoiceRecord {
    return structuredClone(inv);
  }

  getRawInvoice(invoiceId: string): ZiniPayInvoiceRecord | null {
    const inv = this.invoices.get(invoiceId);
    return inv ? this.clone(inv) : null;
  }

  async getInvoice(invoiceId: string): Promise<ZiniPayInvoiceRecord | null> {
    if (this.faults.unavailableError) {
      throw new Error('UNAVAILABLE: Simulated ZiniPay invoice store outage.');
    }
    const inv = this.invoices.get(invoiceId);
    return inv ? this.clone(inv) : null;
  }

  async saveNewInvoice(invoice: ZiniPayInvoiceRecord): Promise<void> {
    return this.runSerialized(() => {
      if (this.invoices.has(invoice.invoiceId)) {
        throw new Error('ALREADY_EXISTS: ZiniPay invoice already exists.');
      }
      this.invoices.set(invoice.invoiceId, this.clone(invoice));
    });
  }

  async incrementWebhookAndRead(invoiceId: string): Promise<{
    found: boolean;
    invoice?: ZiniPayInvoiceRecord;
    isDuplicateCompleted: boolean;
  }> {
    return this.runSerialized(() => {
      const current = this.invoices.get(invoiceId);
      if (!current) return { found: false, isDuplicateCompleted: false };
      const nextCount = (current.webhookEventsCount || 0) + 1;
      const isDuplicateCompleted = nextCount > 1 && current.status === 'COMPLETED';
      const updated: ZiniPayInvoiceRecord = {
        ...this.clone(current),
        webhookEventsCount: nextCount,
        updatedAt: new Date().toISOString(),
      };
      this.invoices.set(invoiceId, updated);
      return {
        found: true,
        invoice: this.clone(updated),
        isDuplicateCompleted,
      };
    });
  }

  async recordVerificationResult(
    invoiceId: string,
    updater: (current: ZiniPayInvoiceRecord) => ZiniPayInvoiceRecord
  ): Promise<ZiniPayInvoiceRecord | null> {
    return this.runSerialized(() => {
      const current = this.invoices.get(invoiceId);
      if (!current) return null;
      const next = updater(this.clone(current));
      if (current.settledInFirestore) {
        next.settledInFirestore = true;
        next.settledAt = next.settledAt || current.settledAt;
      }
      this.invoices.set(invoiceId, this.clone(next));
      return this.clone(next);
    });
  }

  async markSettledAtomic(
    invoiceId: string,
    params: {
      nowIso: string;
      transactionId?: string;
      paymentMethod?: string;
      verifiedAmountBdt?: number;
    }
  ): Promise<{
    found: boolean;
    notCompleted?: boolean;
    alreadySettled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    return this.runSerialized(() => {
      const current = this.invoices.get(invoiceId);
      if (!current) return { found: false, alreadySettled: false };
      if (current.status !== 'COMPLETED' && params.transactionId === undefined) {
        return {
          found: true,
          notCompleted: true,
          alreadySettled: Boolean(current.settledInFirestore),
          invoice: this.clone(current),
        };
      }
      const alreadySettled = Boolean(current.settledInFirestore);
      const updated: ZiniPayInvoiceRecord = {
        ...this.clone(current),
        status: 'COMPLETED',
        transactionId: params.transactionId || current.transactionId,
        paymentMethod: params.paymentMethod || current.paymentMethod,
        verifiedAmountBdt:
          typeof params.verifiedAmountBdt === 'number'
            ? params.verifiedAmountBdt
            : current.verifiedAmountBdt,
        settledInFirestore: true,
        settledAt: current.settledAt || params.nowIso,
        updatedAt: params.nowIso,
      };
      this.invoices.set(invoiceId, updated);
      return {
        found: true,
        alreadySettled,
        invoice: this.clone(updated),
      };
    });
  }

  async cancelIfPendingAtomic(
    invoiceId: string,
    nowIso: string
  ): Promise<{
    found: boolean;
    cancelled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    return this.runSerialized(() => {
      const current = this.invoices.get(invoiceId);
      if (!current) return { found: false, cancelled: false };
      if (current.status !== 'PENDING') {
        return { found: true, cancelled: false, invoice: this.clone(current) };
      }
      const updated: ZiniPayInvoiceRecord = {
        ...this.clone(current),
        status: 'CANCELLED',
        updatedAt: nowIso,
      };
      this.invoices.set(invoiceId, updated);
      return {
        found: true,
        cancelled: true,
        invoice: this.clone(updated),
      };
    });
  }

  async listRecentInvoices(limitCount = 100): Promise<ZiniPayInvoiceRecord[]> {
    return this.runSerialized(() =>
      Array.from(this.invoices.values())
        .filter((inv) => !inv.invoiceId.startsWith('ZINI-TESTSUITE-'))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limitCount)
        .map((inv) => this.clone(inv))
    );
  }
}

export function createSharedMemoryZiniPayInvoiceStore(): SharedMemoryZiniPayInvoiceStore {
  return new SharedMemoryZiniPayInvoiceStore();
}

// ============================================================================
// 4. UNAVAILABLE FAIL-CLOSED ZINIPAY INVOICE STORE
// ============================================================================

export class UnavailableZiniPayInvoiceStore implements ZiniPayInvoiceStore {
  public readonly mode = 'unavailable' as const;
  public readonly supportsServerAuthoritativeMutations = false;
  private readonly reason: string;

  constructor(reason = 'PERMISSION_DENIED: Server Admin Firestore IAM access is unavailable for zinipayInvoices.') {
    this.reason = reason;
  }

  private fail(): never {
    throw new Error(this.reason);
  }

  async getInvoice(): Promise<ZiniPayInvoiceRecord | null> {
    this.fail();
  }
  async saveNewInvoice(): Promise<void> {
    this.fail();
  }
  async incrementWebhookAndRead(): Promise<{
    found: boolean;
    invoice?: ZiniPayInvoiceRecord;
    isDuplicateCompleted: boolean;
  }> {
    this.fail();
  }
  async recordVerificationResult(): Promise<ZiniPayInvoiceRecord | null> {
    this.fail();
  }
  async markSettledAtomic(): Promise<{
    found: boolean;
    notCompleted?: boolean;
    alreadySettled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    this.fail();
  }
  async cancelIfPendingAtomic(): Promise<{
    found: boolean;
    cancelled: boolean;
    invoice?: ZiniPayInvoiceRecord;
  }> {
    this.fail();
  }
  async listRecentInvoices(): Promise<ZiniPayInvoiceRecord[]> {
    return [];
  }
}

export function createUnavailableZiniPayInvoiceStore(reason?: string): ZiniPayInvoiceStore {
  return new UnavailableZiniPayInvoiceStore(reason);
}

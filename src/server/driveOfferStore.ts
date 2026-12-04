import crypto from 'node:crypto';
import { FieldPath, type Firestore, type Timestamp } from 'firebase-admin/firestore';
import {
  CANONICAL_DRIVE_OPERATORS,
  DRIVE_ORDER_STATUSES,
  DRIVE_PAYMENT_METHOD_LABELS_BN,
  type DriveManagementSummary,
  type DriveOfferCategory,
  type DriveOfferRecord,
  type DriveOfferSaveResponse,
  type DriveOfferSimType,
  type DriveOperatorRecord,
  type DriveOperatorSaveResponse,
  type DriveOrderCreateResponse,
  type DriveOrderRecord,
  type DriveOrderSimSelection,
  type DriveOrderStatus,
  type DriveOrderStatusHistoryEvent,
  type DriveOrderStatusUpdateResponse,
  type DrivePaymentMethod,
} from '../types/driveOffer.ts';
import {
  clampDrivePageSize,
  decodeDriveCursor,
  encodeDriveCursor,
} from '../utils/driveReadCache.ts';

export interface DriveOrderIdempotencyRecord {
  idemId: string;
  actorUid: string;
  orderId: string;
  offerId: string;
  requestFingerprint: string;
  createdAt: string;
}

/**
 * Clean abstraction for future third-party / official telecom Drive Pack fulfillment APIs.
 * Zero fake auto-activation is executed in manual/admin-controlled mode.
 */
export interface DriveOfferProviderAdapter {
  providerName: string;
  isConfigured: () => boolean;
  submitDriveActivation?: (params: {
    order: DriveOrderRecord;
  }) => Promise<{
    accepted: boolean;
    providerRef?: string;
    message?: string;
  }>;
}

export interface DriveOfferRestAdapter {
  listAllOperators: (idToken?: string) => Promise<{
    ok: boolean;
    operators: DriveOperatorRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  getOperatorById: (
    operatorId: string,
    idToken?: string
  ) => Promise<{
    ok: boolean;
    operator: DriveOperatorRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  upsertOperatorForAdmin: (params: {
    operator: DriveOperatorRecord;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  deleteOperatorForAdmin: (params: {
    operatorId: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  listAllOffers: (idToken?: string) => Promise<{
    ok: boolean;
    offers: DriveOfferRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  getOfferById: (
    offerId: string,
    idToken?: string
  ) => Promise<{
    ok: boolean;
    offer: DriveOfferRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  upsertOfferForAdmin: (params: {
    offer: DriveOfferRecord;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  deleteOfferForAdmin: (params: {
    offerId: string;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  getOrderById: (
    orderId: string,
    idToken: string
  ) => Promise<{
    ok: boolean;
    order: DriveOrderRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  getIdempotencyLock: (
    idemId: string,
    idToken: string
  ) => Promise<{
    ok: boolean;
    lock: DriveOrderIdempotencyRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  commitOrderAndIdempotency: (params: {
    order: DriveOrderRecord;
    idempotency: DriveOrderIdempotencyRecord;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  listOrdersByOwnerUid: (
    ownerUid: string,
    idToken: string
  ) => Promise<{
    ok: boolean;
    orders: DriveOrderRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  listAllOrdersForAdmin: (idToken: string) => Promise<{
    ok: boolean;
    orders: DriveOrderRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  listOffersPageForAdmin?: (params: {
    pageSize: number;
    cursor?: string | null;
    operatorId?: string;
    category?: 'all' | DriveOfferCategory;
    status?: 'all' | 'active' | 'inactive';
    idToken: string;
  }) => Promise<{
    ok: boolean;
    items: DriveOfferRecord[];
    hasMore: boolean;
    nextCursor: string | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  listOrdersPageForAdmin?: (params: {
    pageSize: number;
    cursor?: string | null;
    status?: 'all' | DriveOrderStatus;
    operatorId?: string;
    sortDir?: 'newest' | 'oldest';
    idToken: string;
  }) => Promise<{
    ok: boolean;
    items: DriveOrderRecord[];
    hasMore: boolean;
    nextCursor: string | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  getManagementSummaryForAdmin?: (idToken: string) => Promise<{
    ok: boolean;
    summary?: DriveManagementSummary;
    errorCode?: string;
    errorMessage?: string;
  }>;
  updateOrderForAdmin: (params: {
    order: DriveOrderRecord;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{2,128}$/;
const SAFE_IDEM_KEY_REGEX = /^[a-zA-Z0-9_-]{12,96}$/;
const ALLOWED_CATEGORIES: readonly DriveOfferCategory[] = [
  'bundle',
  'internet',
  'minute',
];
const ALLOWED_SIM_TYPES: readonly DriveOfferSimType[] = [
  'prepaid',
  'postpaid',
  'both',
];
const ALLOWED_PAYMENT_METHODS: readonly DrivePaymentMethod[] = [
  'platform_wallet_request',
  'manual_bkash',
  'manual_nagad',
  'manual_rocket',
];

export function toIsoStringSafe(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (
    typeof value === 'object' &&
    typeof (value as Timestamp).toDate === 'function'
  ) {
    try {
      return (value as Timestamp).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (value instanceof Date) return value.toISOString();
  return '';
}

export function normalizeDriveMobileNumber(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) {
    return digits.slice(2);
  }
  if (digits.length === 14 && digits.startsWith('008801')) {
    return digits.slice(4);
  }
  return digits;
}

export function isValidDriveBdMobile(mobile: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeDriveMobileNumber(mobile));
}

export function slugifyOperatorId(raw: string): string {
  const base = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return base || `op_${crypto.randomBytes(3).toString('hex')}`;
}

export function normalizeDriveOperatorDoc(
  raw: Record<string, any> | null | undefined,
  fallbackOperatorId?: string
): DriveOperatorRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const operatorId = String(raw.operatorId || fallbackOperatorId || '').trim();
  const name = String(raw.name || '').trim();
  if (!SAFE_ID_REGEX.test(operatorId) || name.length < 2) {
    return null;
  }

  return {
    operatorId,
    name: name.slice(0, 80),
    nameBn: String(raw.nameBn || name).trim().slice(0, 80),
    shortCode: String(raw.shortCode || name.slice(0, 6))
      .trim()
      .toUpperCase()
      .slice(0, 16),
    slug: String(raw.slug || operatorId).trim().toLowerCase().slice(0, 64),
    logoUrl: String(raw.logoUrl || '').trim().slice(0, 900000),
    brandColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.brandColor || '').trim())
      ? String(raw.brandColor).trim()
      : '#EA580C',
    isActive: raw.isActive === true,
    sortOrder: Number.isFinite(Number(raw.sortOrder))
      ? Math.max(0, Math.round(Number(raw.sortOrder)))
      : 0,
    ...(typeof raw.updatedByUid === 'string' && raw.updatedByUid.trim()
      ? { updatedByUid: raw.updatedByUid.trim() }
      : {}),
    ...(typeof raw.updatedByEmail === 'string' && raw.updatedByEmail.trim()
      ? { updatedByEmail: raw.updatedByEmail.trim() }
      : {}),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date(0).toISOString(),
  };
}

export function normalizeDriveOfferDoc(
  raw: Record<string, any> | null | undefined,
  fallbackOfferId?: string
): DriveOfferRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const offerId = String(raw.offerId || fallbackOfferId || '').trim();
  const operatorId = String(raw.operatorId || '').trim();
  const offerName = String(raw.offerName || '').trim();
  const price = Number(raw.sellingPriceBdt);

  if (
    !SAFE_ID_REGEX.test(offerId) ||
    !SAFE_ID_REGEX.test(operatorId) ||
    offerName.length < 2 ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null;
  }

  const rawCat = String(raw.category || 'bundle').trim().toLowerCase();
  const category: DriveOfferCategory = ALLOWED_CATEGORIES.includes(
    rawCat as DriveOfferCategory
  )
    ? (rawCat as DriveOfferCategory)
    : 'bundle';

  const rawSim = String(raw.simType || 'prepaid').trim().toLowerCase();
  const simType: DriveOfferSimType = ALLOWED_SIM_TYPES.includes(
    rawSim as DriveOfferSimType
  )
    ? (rawSim as DriveOfferSimType)
    : 'prepaid';

  return {
    offerId,
    operatorId,
    operatorNameSnapshot: String(raw.operatorNameSnapshot || operatorId)
      .trim()
      .slice(0, 80),
    operatorLogoSnapshot: String(raw.operatorLogoSnapshot || '')
      .trim()
      .slice(0, 900000),
    category,
    offerName: offerName.slice(0, 260),
    internetAmount: String(raw.internetAmount || '').trim().slice(0, 80),
    minuteAmount: String(raw.minuteAmount || '').trim().slice(0, 80),
    smsAmount: String(raw.smsAmount || '').trim().slice(0, 80),
    validity: String(raw.validity || '').trim().slice(0, 80),
    cashbackText: String(raw.cashbackText || '').trim().slice(0, 120),
    packageCode: String(raw.packageCode || '').trim().slice(0, 64),
    sellingPriceBdt: Math.round(price * 100) / 100,
    simType,
    description: String(raw.description || '').trim().slice(0, 1000),
    isActive: raw.isActive === true,
    sortOrder: Number.isFinite(Number(raw.sortOrder))
      ? Math.max(0, Math.round(Number(raw.sortOrder)))
      : 0,
    ...(typeof raw.updatedByUid === 'string' && raw.updatedByUid.trim()
      ? { updatedByUid: raw.updatedByUid.trim() }
      : {}),
    ...(typeof raw.updatedByEmail === 'string' && raw.updatedByEmail.trim()
      ? { updatedByEmail: raw.updatedByEmail.trim() }
      : {}),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date(0).toISOString(),
  };
}

export function normalizeDriveOrderDoc(
  raw: Record<string, any> | null | undefined,
  fallbackOrderId?: string
): DriveOrderRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const orderId = String(raw.orderId || fallbackOrderId || '').trim();
  const ownerUid = String(raw.ownerUid || '').trim();
  const offerId = String(raw.offerId || '').trim();
  const amount = Number(raw.orderAmountBdt);

  if (
    !orderId ||
    !ownerUid ||
    !offerId ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    return null;
  }

  const rawStatus = String(raw.status || 'Pending').trim();
  const status: DriveOrderStatus = DRIVE_ORDER_STATUSES.includes(
    rawStatus as DriveOrderStatus
  )
    ? (rawStatus as DriveOrderStatus)
    : 'Pending';

  const rawCat = String(raw.categorySnapshot || 'bundle').trim().toLowerCase();
  const categorySnapshot: DriveOfferCategory = ALLOWED_CATEGORIES.includes(
    rawCat as DriveOfferCategory
  )
    ? (rawCat as DriveOfferCategory)
    : 'bundle';

  const rawSim = String(raw.simType || 'prepaid').trim().toLowerCase();
  const simType: DriveOrderSimSelection =
    rawSim === 'postpaid' ? 'postpaid' : 'prepaid';

  const rawPay = String(raw.paymentMethod || 'platform_wallet_request').trim();
  const paymentMethod: DrivePaymentMethod = ALLOWED_PAYMENT_METHODS.includes(
    rawPay as DrivePaymentMethod
  )
    ? (rawPay as DrivePaymentMethod)
    : 'platform_wallet_request';

  const historyRaw = Array.isArray(raw.statusHistory) ? raw.statusHistory : [];
  const statusHistory: DriveOrderStatusHistoryEvent[] = historyRaw
    .filter((ev) => ev && typeof ev === 'object')
    .map((ev: any) => ({
      status: DRIVE_ORDER_STATUSES.includes(ev.status) ? ev.status : status,
      previousStatus: ev.previousStatus || 'None',
      note: String(ev.note || '').trim().slice(0, 600),
      changedByUid: String(ev.changedByUid || ownerUid).trim(),
      changedByEmail: String(ev.changedByEmail || '').trim(),
      actorRole:
        ev.actorRole === 'admin' || ev.actorRole === 'system'
          ? ev.actorRole
          : 'user',
      changedAt: toIsoStringSafe(ev.changedAt) || new Date(0).toISOString(),
    }));

  return {
    orderId,
    ownerUid,
    ownerName: String(raw.ownerName || 'রিসেলার').trim().slice(0, 120),
    ownerEmail: String(raw.ownerEmail || '').trim().slice(0, 160),
    customerMobile: String(raw.customerMobile || '').trim().slice(0, 20),
    operatorId: String(raw.operatorId || '').trim().slice(0, 64),
    operatorNameSnapshot: String(raw.operatorNameSnapshot || '').trim().slice(0, 80),
    operatorLogoSnapshot: String(raw.operatorLogoSnapshot || '').trim().slice(0, 900000),
    offerId,
    offerNameSnapshot: String(raw.offerNameSnapshot || '').trim().slice(0, 260),
    categorySnapshot,
    internetAmountSnapshot: String(raw.internetAmountSnapshot || '').trim().slice(0, 80),
    minuteAmountSnapshot: String(raw.minuteAmountSnapshot || '').trim().slice(0, 80),
    smsAmountSnapshot: String(raw.smsAmountSnapshot || '').trim().slice(0, 80),
    validitySnapshot: String(raw.validitySnapshot || '').trim().slice(0, 80),
    cashbackSnapshot: String(raw.cashbackSnapshot || '').trim().slice(0, 120),
    packageCodeSnapshot: String(raw.packageCodeSnapshot || '').trim().slice(0, 64),
    descriptionSnapshot: String(raw.descriptionSnapshot || '').trim().slice(0, 1000),
    simType,
    orderAmountBdt: Math.round(amount * 100) / 100,
    paymentMethod,
    paymentMethodLabelBn:
      String(raw.paymentMethodLabelBn || '').trim() ||
      DRIVE_PAYMENT_METHOD_LABELS_BN[paymentMethod],
    paymentStatus:
      raw.paymentStatus === 'Paid' ||
      raw.paymentStatus === 'Failed' ||
      raw.paymentStatus === 'Cancelled'
        ? raw.paymentStatus
        : 'Pending',
    paymentInfoSnapshot: String(raw.paymentInfoSnapshot || '').trim().slice(0, 300),
    status,
    statusHistory,
    adminNote: String(raw.adminNote || '').trim().slice(0, 1000),
    idempotencyKey: String(raw.idempotencyKey || '').trim().slice(0, 96),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date(0).toISOString(),
  };
}

export function sortDriveOperators(
  operators: DriveOperatorRecord[]
): DriveOperatorRecord[] {
  return [...operators].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });
}

export function sortDriveOffers(offers: DriveOfferRecord[]): DriveOfferRecord[] {
  return [...offers].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

export function sortDriveOrdersNewestFirst(
  orders: DriveOrderRecord[]
): DriveOrderRecord[] {
  return [...orders].sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
}

export function buildDriveOfferId(): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `DRVOFF-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export function buildDriveOrderId(): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `DRV-${yyyy}${mm}${dd}-${rand}`;
}

export function buildDriveOrderIdempotencyDocId(idempotencyKey: string): string {
  return `DRVIDEM-${idempotencyKey}`;
}

export function computeDriveOrderFingerprint(params: {
  ownerUid: string;
  offerId: string;
  customerMobile: string;
  simType: DriveOrderSimSelection;
  paymentMethod: DrivePaymentMethod;
}): string {
  const canonical = [
    params.ownerUid.trim(),
    params.offerId.trim(),
    params.customerMobile.trim(),
    params.simType,
    params.paymentMethod,
  ].join('|');
  return crypto
    .createHash('sha256')
    .update(canonical, 'utf8')
    .digest('hex')
    .slice(0, 64);
}

export function buildAdminFirestoreDriveAdapter(
  adminFirestore: Firestore
): DriveOfferRestAdapter {
  return {
    async listAllOperators() {
      try {
        const snap = await adminFirestore.collection('driveOperators').get();
        const items: DriveOperatorRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOperatorDoc(docSnap.data(), docSnap.id);
          if (parsed) items.push(parsed);
        }
        return { ok: true, operators: sortDriveOperators(items) };
      } catch (err: any) {
        return {
          ok: false,
          operators: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query driveOperators',
        };
      }
    },

    async getOperatorById(operatorId: string) {
      try {
        const snap = await adminFirestore
          .collection('driveOperators')
          .doc(operatorId)
          .get();
        if (!snap.exists) return { ok: true, operator: null };
        return {
          ok: true,
          operator: normalizeDriveOperatorDoc(snap.data(), snap.id),
        };
      } catch (err: any) {
        return {
          ok: false,
          operator: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to fetch driveOperator',
        };
      }
    },

    async upsertOperatorForAdmin({ operator }) {
      try {
        await adminFirestore
          .collection('driveOperators')
          .doc(operator.operatorId)
          .set(operator);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_UPSERT_FAILED'),
          errorMessage: err?.message || 'Unable to save driveOperator',
        };
      }
    },

    async deleteOperatorForAdmin({ operatorId }) {
      try {
        await adminFirestore
          .collection('driveOperators')
          .doc(operatorId)
          .delete();
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_DELETE_FAILED'),
          errorMessage: err?.message || 'Unable to delete driveOperator',
        };
      }
    },

    async listAllOffers() {
      try {
        const snap = await adminFirestore.collection('driveOffers').get();
        const items: DriveOfferRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOfferDoc(docSnap.data(), docSnap.id);
          if (parsed) items.push(parsed);
        }
        return { ok: true, offers: sortDriveOffers(items) };
      } catch (err: any) {
        return {
          ok: false,
          offers: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query driveOffers',
        };
      }
    },

    async getOfferById(offerId: string) {
      try {
        const snap = await adminFirestore
          .collection('driveOffers')
          .doc(offerId)
          .get();
        if (!snap.exists) return { ok: true, offer: null };
        return { ok: true, offer: normalizeDriveOfferDoc(snap.data(), snap.id) };
      } catch (err: any) {
        return {
          ok: false,
          offer: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to fetch driveOffer',
        };
      }
    },

    async upsertOfferForAdmin({ offer }) {
      try {
        await adminFirestore
          .collection('driveOffers')
          .doc(offer.offerId)
          .set(offer);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_UPSERT_FAILED'),
          errorMessage: err?.message || 'Unable to save driveOffer',
        };
      }
    },

    async deleteOfferForAdmin({ offerId }) {
      try {
        await adminFirestore.collection('driveOffers').doc(offerId).delete();
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_DELETE_FAILED'),
          errorMessage: err?.message || 'Unable to delete driveOffer',
        };
      }
    },

    async getOrderById(orderId: string) {
      try {
        const snap = await adminFirestore
          .collection('driveOrders')
          .doc(orderId)
          .get();
        if (!snap.exists) return { ok: true, order: null };
        return { ok: true, order: normalizeDriveOrderDoc(snap.data(), snap.id) };
      } catch (err: any) {
        return {
          ok: false,
          order: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to fetch driveOrder',
        };
      }
    },

    async getIdempotencyLock(idemId: string) {
      try {
        const snap = await adminFirestore
          .collection('driveOrderIdempotency')
          .doc(idemId)
          .get();
        if (!snap.exists) return { ok: true, lock: null };
        const raw = snap.data() as Record<string, any>;
        return {
          ok: true,
          lock: {
            idemId: String(raw.idemId || snap.id),
            actorUid: String(raw.actorUid || ''),
            orderId: String(raw.orderId || ''),
            offerId: String(raw.offerId || ''),
            requestFingerprint: String(raw.requestFingerprint || ''),
            createdAt: toIsoStringSafe(raw.createdAt),
          },
        };
      } catch (err: any) {
        return {
          ok: false,
          lock: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to read driveOrderIdempotency',
        };
      }
    },

    async commitOrderAndIdempotency({ order, idempotency }) {
      try {
        await adminFirestore.runTransaction(async (tx) => {
          const opRef = adminFirestore
            .collection('driveOperators')
            .doc(order.operatorId);
          const offerRef = adminFirestore
            .collection('driveOffers')
            .doc(order.offerId);
          const idemRef = adminFirestore
            .collection('driveOrderIdempotency')
            .doc(idempotency.idemId);
          const orderRef = adminFirestore
            .collection('driveOrders')
            .doc(order.orderId);

          const [opSnap, offerSnap, idemSnap, orderSnap] = await Promise.all([
            tx.get(opRef),
            tx.get(offerRef),
            tx.get(idemRef),
            tx.get(orderRef),
          ]);

          if (!offerSnap.exists) {
            throw new Error('OFFER_NOT_FOUND');
          }
          const liveOffer = normalizeDriveOfferDoc(
            offerSnap.data(),
            offerSnap.id
          );
          if (!liveOffer || !liveOffer.isActive) {
            throw new Error('OFFER_INACTIVE');
          }
          if (opSnap.exists) {
            const liveOp = normalizeDriveOperatorDoc(opSnap.data(), opSnap.id);
            if (!liveOp || !liveOp.isActive) {
              throw new Error('OPERATOR_INACTIVE');
            }
          } else {
            throw new Error('OPERATOR_NOT_FOUND');
          }
          if (liveOffer.sellingPriceBdt !== order.orderAmountBdt) {
            throw new Error(`PRICE_MISMATCH:${liveOffer.sellingPriceBdt}`);
          }
          if (idemSnap.exists) {
            throw new Error('DUPLICATE_IDEMPOTENCY');
          }
          if (orderSnap.exists) {
            throw new Error('ORDER_ID_COLLISION');
          }

          tx.create(orderRef, order);
          tx.create(idemRef, idempotency);
        });
        return { ok: true, status: 200 };
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg === 'OFFER_NOT_FOUND' || msg === 'OPERATOR_NOT_FOUND') {
          return { ok: false, status: 404, errorCode: msg, errorMessage: msg };
        }
        if (msg === 'OFFER_INACTIVE' || msg === 'OPERATOR_INACTIVE') {
          return { ok: false, status: 403, errorCode: msg, errorMessage: msg };
        }
        if (
          msg.startsWith('PRICE_MISMATCH:') ||
          msg === 'DUPLICATE_IDEMPOTENCY' ||
          msg === 'ORDER_ID_COLLISION'
        ) {
          return {
            ok: false,
            status: 409,
            errorCode: msg.split(':')[0],
            errorMessage: msg,
          };
        }
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'TX_FAILED'),
          errorMessage: msg || 'Transaction commit failed',
        };
      }
    },

    async listOrdersByOwnerUid(ownerUid: string) {
      try {
        const snap = await adminFirestore
          .collection('driveOrders')
          .where('ownerUid', '==', ownerUid)
          .get();
        const items: DriveOrderRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOrderDoc(docSnap.data(), docSnap.id);
          if (parsed && parsed.ownerUid === ownerUid) {
            items.push(parsed);
          }
        }
        return { ok: true, orders: sortDriveOrdersNewestFirst(items) };
      } catch (err: any) {
        return {
          ok: false,
          orders: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query driveOrders',
        };
      }
    },

    async listAllOrdersForAdmin() {
      try {
        const snap = await adminFirestore.collection('driveOrders').get();
        const items: DriveOrderRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOrderDoc(docSnap.data(), docSnap.id);
          if (parsed) items.push(parsed);
        }
        return { ok: true, orders: sortDriveOrdersNewestFirst(items) };
      } catch (err: any) {
        return {
          ok: false,
          orders: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query all driveOrders',
        };
      }
    },

    async listOffersPageForAdmin({
      pageSize,
      cursor,
      operatorId,
      category,
      status,
    }) {
      try {
        const clampedSize = clampDrivePageSize(pageSize, 15, 10, 20);
        const decodedCursor = decodeDriveCursor(cursor);
        const hasOpFilter = Boolean(operatorId && operatorId !== 'all');
        const hasCatFilter = Boolean(category && category !== 'all');
        const hasStatusFilter = Boolean(status && status !== 'all');
        const hasSingleFilter = hasOpFilter || hasCatFilter || hasStatusFilter;

        let q: FirebaseFirestore.Query = adminFirestore.collection('driveOffers');
        if (hasOpFilter) {
          q = q.where('operatorId', '==', operatorId).orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor?.id) q = q.startAfter(decodedCursor.id);
        } else if (hasStatusFilter) {
          q = q
            .where('isActive', '==', status === 'active')
            .orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor?.id) q = q.startAfter(decodedCursor.id);
        } else if (hasCatFilter) {
          q = q.where('category', '==', category).orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor?.id) q = q.startAfter(decodedCursor.id);
        } else {
          q = q.orderBy('sortOrder', 'asc').orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor && typeof decodedCursor.v === 'number') {
            q = q.startAfter(decodedCursor.v, decodedCursor.id);
          }
        }

        const snap = await q.limit(clampedSize + 1).get();
        const rawDocs: DriveOfferRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOfferDoc(docSnap.data(), docSnap.id);
          if (parsed) rawDocs.push(parsed);
        }
        const hasMore = rawDocs.length > clampedSize;
        const pageSlice = hasMore ? rawDocs.slice(0, clampedSize) : rawDocs;
        const lastRaw = pageSlice[pageSlice.length - 1];
        const nextCursor =
          hasMore && lastRaw
            ? encodeDriveCursor(
                hasSingleFilter
                  ? { v: lastRaw.offerId, id: lastRaw.offerId, f: '__name__' }
                  : { v: lastRaw.sortOrder, id: lastRaw.offerId, f: 'sortOrder' }
              )
            : null;

        const filtered = pageSlice.filter((offer) => {
          if (hasOpFilter && offer.operatorId !== operatorId) return false;
          if (hasCatFilter && offer.category !== category) return false;
          if (status === 'active' && !offer.isActive) return false;
          if (status === 'inactive' && offer.isActive) return false;
          return true;
        });

        return { ok: true, items: filtered, hasMore, nextCursor };
      } catch (err: any) {
        return {
          ok: false,
          items: [],
          hasMore: false,
          nextCursor: null,
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to paginate driveOffers',
        };
      }
    },

    async listOrdersPageForAdmin({
      pageSize,
      cursor,
      status,
      operatorId,
      sortDir = 'newest',
    }) {
      try {
        const clampedSize = clampDrivePageSize(pageSize, 15, 10, 20);
        const decodedCursor = decodeDriveCursor(cursor);
        const hasStatusFilter = Boolean(status && status !== 'all');
        const hasOpFilter = Boolean(operatorId && operatorId !== 'all');
        const hasFilter = hasStatusFilter || hasOpFilter;
        const dir: 'asc' | 'desc' = sortDir === 'oldest' ? 'asc' : 'desc';

        let q: FirebaseFirestore.Query = adminFirestore.collection('driveOrders');
        if (hasStatusFilter) {
          q = q.where('status', '==', status).orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor?.id) q = q.startAfter(decodedCursor.id);
        } else if (hasOpFilter) {
          q = q.where('operatorId', '==', operatorId).orderBy(FieldPath.documentId(), 'asc');
          if (decodedCursor?.id) q = q.startAfter(decodedCursor.id);
        } else {
          q = q.orderBy('createdAt', dir).orderBy(FieldPath.documentId(), dir);
          if (decodedCursor && typeof decodedCursor.v === 'string') {
            q = q.startAfter(decodedCursor.v, decodedCursor.id);
          }
        }

        const snap = await q.limit(clampedSize + 1).get();
        const rawDocs: DriveOrderRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDriveOrderDoc(docSnap.data(), docSnap.id);
          if (parsed) rawDocs.push(parsed);
        }
        const hasMore = rawDocs.length > clampedSize;
        const pageSlice = hasMore ? rawDocs.slice(0, clampedSize) : rawDocs;
        const lastRaw = pageSlice[pageSlice.length - 1];
        const nextCursor =
          hasMore && lastRaw
            ? encodeDriveCursor(
                hasFilter
                  ? { v: lastRaw.orderId, id: lastRaw.orderId, f: '__name__' }
                  : { v: lastRaw.createdAt, id: lastRaw.orderId, f: 'createdAt' }
              )
            : null;

        const filtered = pageSlice.filter((order) => {
          if (hasStatusFilter && order.status !== status) return false;
          if (hasOpFilter && order.operatorId !== operatorId) return false;
          return true;
        });

        return {
          ok: true,
          items: hasFilter
            ? [...filtered].sort((a, b) =>
                sortDir === 'oldest'
                  ? String(a.createdAt).localeCompare(String(b.createdAt))
                  : String(b.createdAt).localeCompare(String(a.createdAt))
              )
            : filtered,
          hasMore,
          nextCursor,
        };
      } catch (err: any) {
        return {
          ok: false,
          items: [],
          hasMore: false,
          nextCursor: null,
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to paginate driveOrders',
        };
      }
    },

    async getManagementSummaryForAdmin() {
      try {
        const offersCol = adminFirestore.collection('driveOffers');
        const ordersCol = adminFirestore.collection('driveOrders');
        const [
          totalOffersSnap,
          activeOffersSnap,
          totalOrdersSnap,
          pendingSnap,
          processingSnap,
          completedSnap,
          failedSnap,
        ] = await Promise.all([
          offersCol.count().get(),
          offersCol.where('isActive', '==', true).count().get(),
          ordersCol.count().get(),
          ordersCol.where('status', '==', 'Pending').count().get(),
          ordersCol.where('status', '==', 'Processing').count().get(),
          ordersCol.where('status', '==', 'Completed').count().get(),
          ordersCol.where('status', '==', 'Failed').count().get(),
        ]);

        const totalOffers = Number(totalOffersSnap.data().count || 0);
        const activeOffers = Number(activeOffersSnap.data().count || 0);
        const totalOrders = Number(totalOrdersSnap.data().count || 0);
        const pendingOrders = Number(pendingSnap.data().count || 0);
        const processingOrders = Number(processingSnap.data().count || 0);
        const completedOrders = Number(completedSnap.data().count || 0);
        const failedOrders = Number(failedSnap.data().count || 0);
        const cancelledOrders = Math.max(
          0,
          totalOrders - pendingOrders - processingOrders - completedOrders - failedOrders
        );

        return {
          ok: true,
          summary: {
            totalOffers,
            activeOffers,
            inactiveOffers: Math.max(0, totalOffers - activeOffers),
            totalOrders,
            pendingOrders,
            processingOrders,
            completedOrders,
            failedOrders,
            cancelledOrders,
            source: 'aggregation_count',
            computedAt: new Date().toISOString(),
          },
        };
      } catch (err: any) {
        return {
          ok: false,
          errorCode: String(err?.code || 'ADMIN_SUMMARY_FAILED'),
          errorMessage: err?.message || 'Unable to compute drive summary counts',
        };
      }
    },

    async updateOrderForAdmin({ order }) {
      try {
        await adminFirestore
          .collection('driveOrders')
          .doc(order.orderId)
          .set(order);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_UPDATE_FAILED'),
          errorMessage: err?.message || 'Unable to update driveOrder',
        };
      }
    },
  };
}

export function computeDriveManagementSummaryFromRecords(
  offers: DriveOfferRecord[],
  orders: DriveOrderRecord[]
): DriveManagementSummary {
  const activeOffers = offers.filter((o) => o.isActive).length;
  const pendingOrders = orders.filter((o) => o.status === 'Pending').length;
  const processingOrders = orders.filter((o) => o.status === 'Processing').length;
  const completedOrders = orders.filter((o) => o.status === 'Completed').length;
  const failedOrders = orders.filter((o) => o.status === 'Failed').length;
  const cancelledOrders = orders.filter((o) => o.status === 'Cancelled').length;
  return {
    totalOffers: offers.length,
    activeOffers,
    inactiveOffers: Math.max(0, offers.length - activeOffers),
    totalOrders: orders.length,
    pendingOrders,
    processingOrders,
    completedOrders,
    failedOrders,
    cancelledOrders,
    source: 'live_adapter',
    computedAt: new Date().toISOString(),
  };
}

export function paginateDriveOffersInMemory(
  allOffers: DriveOfferRecord[],
  params: {
    pageSize?: number;
    cursor?: string | null;
    operatorId?: string;
    category?: 'all' | DriveOfferCategory;
    status?: 'all' | 'active' | 'inactive';
  }
): {
  items: DriveOfferRecord[];
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
} {
  const pageSize = clampDrivePageSize(params.pageSize, 15, 10, 20);
  const filtered = allOffers
    .filter((offer) => {
      if (params.operatorId && params.operatorId !== 'all' && offer.operatorId !== params.operatorId) {
        return false;
      }
      if (params.category && params.category !== 'all' && offer.category !== params.category) {
        return false;
      }
      if (params.status === 'active' && !offer.isActive) return false;
      if (params.status === 'inactive' && offer.isActive) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.offerId.localeCompare(b.offerId);
    });

  const decoded = decodeDriveCursor(params.cursor);
  let startIndex = 0;
  if (decoded?.id) {
    const idx = filtered.findIndex((item) => item.offerId === decoded.id);
    if (idx >= 0) {
      startIndex = idx + 1;
    } else if (typeof decoded.v === 'number') {
      const cursorOrder = decoded.v;
      const nextIdx = filtered.findIndex(
        (item) =>
          item.sortOrder > cursorOrder ||
          (item.sortOrder === cursorOrder && item.offerId > decoded.id)
      );
      startIndex = nextIdx >= 0 ? nextIdx : filtered.length;
    }
  }

  const slice = filtered.slice(startIndex, startIndex + pageSize + 1);
  const hasMore = slice.length > pageSize;
  const items = hasMore ? slice.slice(0, pageSize) : slice;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeDriveCursor({
          v: lastItem.sortOrder,
          id: lastItem.offerId,
          f: 'sortOrder',
        })
      : null;

  return { items, pageSize, hasMore, nextCursor };
}

export function paginateDriveOrdersInMemory(
  allOrders: DriveOrderRecord[],
  params: {
    pageSize?: number;
    cursor?: string | null;
    status?: 'all' | DriveOrderStatus;
    operatorId?: string;
    sortDir?: 'newest' | 'oldest';
  }
): {
  items: DriveOrderRecord[];
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
} {
  const pageSize = clampDrivePageSize(params.pageSize, 15, 10, 20);
  const sortDir = params.sortDir === 'oldest' ? 'oldest' : 'newest';

  const filtered = allOrders
    .filter((order) => {
      if (params.status && params.status !== 'all' && order.status !== params.status) {
        return false;
      }
      if (params.operatorId && params.operatorId !== 'all' && order.operatorId !== params.operatorId) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const cmp =
        sortDir === 'oldest'
          ? String(a.createdAt).localeCompare(String(b.createdAt))
          : String(b.createdAt).localeCompare(String(a.createdAt));
      if (cmp !== 0) return cmp;
      return sortDir === 'oldest'
        ? a.orderId.localeCompare(b.orderId)
        : b.orderId.localeCompare(a.orderId);
    });

  const decoded = decodeDriveCursor(params.cursor);
  let startIndex = 0;
  if (decoded?.id) {
    const idx = filtered.findIndex((item) => item.orderId === decoded.id);
    if (idx >= 0) {
      startIndex = idx + 1;
    } else if (typeof decoded.v === 'string') {
      const nextIdx = filtered.findIndex((item) => {
        const c = String(item.createdAt).localeCompare(decoded.v as string);
        return sortDir === 'oldest' ? c > 0 : c < 0;
      });
      startIndex = nextIdx >= 0 ? nextIdx : filtered.length;
    }
  }

  const slice = filtered.slice(startIndex, startIndex + pageSize + 1);
  const hasMore = slice.length > pageSize;
  const items = hasMore ? slice.slice(0, pageSize) : slice;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? encodeDriveCursor({
          v: lastItem.createdAt,
          id: lastItem.orderId,
          f: 'createdAt',
        })
      : null;

  return { items, pageSize, hasMore, nextCursor };
}

export async function saveAuthoritativeDriveOperator(params: {
  adminUid: string;
  adminEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: DriveOfferRestAdapter;
}): Promise<{ statusCode: number; body: DriveOperatorSaveResponse }> {
  const { adminUid, adminEmail, idToken, input, adapter } = params;

  const name = String(input?.name || '').trim();
  const nameBn = String(input?.nameBn || name).trim();
  const shortCode = String(input?.shortCode || name.slice(0, 6))
    .trim()
    .toUpperCase();
  const rawOperatorId = String(input?.operatorId || '').trim();
  const slug = String(input?.slug || rawOperatorId || name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');
  const operatorId = rawOperatorId || slugifyOperatorId(slug || name);
  const logoUrl = String(input?.logoUrl || '').trim();
  const brandColor = /^#[0-9a-fA-F]{6}$/.test(String(input?.brandColor || '').trim())
    ? String(input.brandColor).trim()
    : '#EA580C';
  const isActive = input?.isActive !== false;
  const sortOrder = Number.isFinite(Number(input?.sortOrder))
    ? Math.max(0, Math.round(Number(input.sortOrder)))
    : 0;

  if (!SAFE_ID_REGEX.test(operatorId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OPERATOR_ID',
        messageBn: 'অপারেটর আইডি সঠিক ফরম্যাটে নেই।',
      },
    };
  }
  if (name.length < 2 || name.length > 80) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OPERATOR_NAME',
        messageBn: 'অপারেটরের নাম কমপক্ষে ২ অক্ষরের হতে হবে।',
      },
    };
  }
  if (shortCode.length < 1 || shortCode.length > 16) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_SHORT_CODE',
        messageBn: 'অপারেটর শর্ট কোড সঠিক নয়।',
      },
    };
  }

  const existingRes = await adapter.getOperatorById(operatorId, idToken);
  const existing = existingRes.ok ? existingRes.operator : null;
  const nowIso = new Date().toISOString();

  const operatorDoc: DriveOperatorRecord = {
    operatorId,
    name,
    nameBn: nameBn || name,
    shortCode,
    slug: slug || operatorId,
    logoUrl: logoUrl.slice(0, 900000),
    brandColor,
    isActive,
    sortOrder,
    updatedByUid: adminUid,
    ...(adminEmail ? { updatedByEmail: adminEmail } : {}),
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const upsertRes = await adapter.upsertOperatorForAdmin({
    operator: operatorDoc,
    idToken,
  });
  if (!upsertRes.ok) {
    return {
      statusCode: upsertRes.status >= 400 ? upsertRes.status : 500,
      body: {
        ok: false,
        errorCode: upsertRes.errorCode || 'OPERATOR_SAVE_FAILED',
        messageBn:
          upsertRes.errorMessage || 'অপারেটর ডাটাবেসে সংরক্ষণ করা যায়নি।',
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      operator: operatorDoc,
      messageBn: `অপারেটর "${operatorDoc.name}" সফলভাবে সংরক্ষিত হয়েছে।`,
    },
  };
}

export async function seedDefaultDriveOperatorsForAdmin(params: {
  adminUid: string;
  adminEmail: string;
  idToken: string;
  adapter: DriveOfferRestAdapter;
}): Promise<{
  statusCode: number;
  ok: boolean;
  operators: DriveOperatorRecord[];
  messageBn: string;
}> {
  const existingRes = await params.adapter.listAllOperators(params.idToken);
  const existingMap = new Map(
    (existingRes.operators || []).map((op) => [op.operatorId, op])
  );
  const nowIso = new Date().toISOString();
  const saved: DriveOperatorRecord[] = [];

  for (const preset of CANONICAL_DRIVE_OPERATORS) {
    const existing = existingMap.get(preset.operatorId);
    if (existing) {
      saved.push(existing);
      continue;
    }
    const doc: DriveOperatorRecord = {
      ...preset,
      updatedByUid: params.adminUid,
      ...(params.adminEmail ? { updatedByEmail: params.adminEmail } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const res = await params.adapter.upsertOperatorForAdmin({
      operator: doc,
      idToken: params.idToken,
    });
    if (res.ok) {
      saved.push(doc);
    }
  }

  return {
    statusCode: 200,
    ok: true,
    operators: sortDriveOperators(saved),
    messageBn: 'ডিফল্ট অপারেটরগুলো সফলভাবে লোড করা হয়েছে।',
  };
}

export async function saveAuthoritativeDriveOffer(params: {
  adminUid: string;
  adminEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: DriveOfferRestAdapter;
}): Promise<{ statusCode: number; body: DriveOfferSaveResponse }> {
  const { adminUid, adminEmail, idToken, input, adapter } = params;

  const rawOfferId = String(input?.offerId || '').trim();
  const offerId = rawOfferId || buildDriveOfferId();
  const operatorId = String(input?.operatorId || '').trim();
  const rawCategory = String(input?.category || '').trim().toLowerCase();
  const offerName = String(input?.offerName || '').trim();
  const internetAmount = String(input?.internetAmount || '').trim();
  const minuteAmount = String(input?.minuteAmount || '').trim();
  const smsAmount = String(input?.smsAmount || '').trim();
  const validity = String(input?.validity || '').trim();
  const cashbackText = String(input?.cashbackText || '').trim();
  const packageCode = String(input?.packageCode || '').trim();
  const sellingPriceBdt = Number(input?.sellingPriceBdt);
  const rawSimType = String(input?.simType || 'prepaid').trim().toLowerCase();
  const description = String(input?.description || '').trim();
  const isActive = input?.isActive !== false;
  const sortOrder = Number.isFinite(Number(input?.sortOrder))
    ? Math.max(0, Math.round(Number(input.sortOrder)))
    : 0;

  if (!SAFE_ID_REGEX.test(offerId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OFFER_ID',
        messageBn: 'অফার আইডি সঠিক ফরম্যাটে নেই।',
      },
    };
  }
  if (!SAFE_ID_REGEX.test(operatorId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OPERATOR_ID',
        messageBn: 'অনুগ্রহ করে একটি বৈধ অপারেটর নির্বাচন করুন।',
      },
    };
  }
  if (!ALLOWED_CATEGORIES.includes(rawCategory as DriveOfferCategory)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_CATEGORY',
        messageBn: 'অফার ক্যাটাগরি অবশ্যই Bundle, Internet অথবা Minute হতে হবে।',
      },
    };
  }
  if (offerName.length < 2 || offerName.length > 260) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OFFER_NAME',
        messageBn: 'অফারের নাম ২ থেকে ২৬০ অক্ষরের মধ্যে হতে হবে।',
      },
    };
  }
  if (
    !Number.isFinite(sellingPriceBdt) ||
    sellingPriceBdt <= 0 ||
    sellingPriceBdt > 500000
  ) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_SELLING_PRICE',
        messageBn: 'বিক্রয়মূল্য শূন্যের চেয়ে বেশি সঠিক সংখ্যা হতে হবে।',
      },
    };
  }
  if (!ALLOWED_SIM_TYPES.includes(rawSimType as DriveOfferSimType)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_SIM_TYPE',
        messageBn: 'সিমের ধরন Prepaid, Postpaid অথবা Both হতে হবে।',
      },
    };
  }

  const opRes = await adapter.getOperatorById(operatorId, idToken);
  if (!opRes.ok) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: opRes.errorCode || 'OPERATOR_LOOKUP_FAILED',
        messageBn: opRes.errorMessage || 'অপারেটর যাচাই করা যায়নি।',
      },
    };
  }
  if (!opRes.operator) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'OPERATOR_NOT_FOUND',
        messageBn: 'নির্বাচিত অপারেটরটি ডাটাবেসে পাওয়া যায়নি। আগে অপারেটর যুক্ত করুন।',
      },
    };
  }

  let existingCreatedAt = '';
  if (rawOfferId) {
    const existingRes = await adapter.getOfferById(offerId, idToken);
    if (existingRes.ok && existingRes.offer) {
      existingCreatedAt = existingRes.offer.createdAt;
    }
  }

  const nowIso = new Date().toISOString();
  const offerDoc: DriveOfferRecord = {
    offerId,
    operatorId: opRes.operator.operatorId,
    operatorNameSnapshot: opRes.operator.name,
    operatorLogoSnapshot: opRes.operator.logoUrl,
    category: rawCategory as DriveOfferCategory,
    offerName,
    internetAmount: internetAmount.slice(0, 80),
    minuteAmount: minuteAmount.slice(0, 80),
    smsAmount: smsAmount.slice(0, 80),
    validity: validity.slice(0, 80),
    cashbackText: cashbackText.slice(0, 120),
    packageCode: packageCode.slice(0, 64),
    sellingPriceBdt: Math.round(sellingPriceBdt * 100) / 100,
    simType: rawSimType as DriveOfferSimType,
    description: description.slice(0, 1000),
    isActive,
    sortOrder,
    updatedByUid: adminUid,
    ...(adminEmail ? { updatedByEmail: adminEmail } : {}),
    createdAt: existingCreatedAt || nowIso,
    updatedAt: nowIso,
  };

  const upsertRes = await adapter.upsertOfferForAdmin({ offer: offerDoc, idToken });
  if (!upsertRes.ok) {
    return {
      statusCode: upsertRes.status >= 400 ? upsertRes.status : 500,
      body: {
        ok: false,
        errorCode: upsertRes.errorCode || 'OFFER_SAVE_FAILED',
        messageBn:
          upsertRes.errorMessage || 'ড্রাইভ অফার ডাটাবেসে সংরক্ষণ করা যায়নি।',
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      offer: offerDoc,
      messageBn: `ড্রাইভ অফার "${offerDoc.offerName}" সফলভাবে সংরক্ষিত হয়েছে।`,
    },
  };
}

export async function placeAuthoritativeDriveOfferOrder(params: {
  callerUid: string;
  callerName: string;
  callerEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: DriveOfferRestAdapter;
  providerAdapter?: DriveOfferProviderAdapter;
}): Promise<{ statusCode: number; body: DriveOrderCreateResponse }> {
  const {
    callerUid,
    callerName,
    callerEmail,
    idToken,
    input,
    adapter,
    providerAdapter,
  } = params;

  if (!callerUid || !SAFE_ID_REGEX.test(callerUid)) {
    return {
      statusCode: 401,
      body: {
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: 'অর্ডার করতে অনুগ্রহ করে প্রথমে লগইন করুন।',
      },
    };
  }

  const offerId = String(input?.offerId || '').trim();
  const normalizedMobile = normalizeDriveMobileNumber(input?.customerMobile);
  const rawSimType = String(input?.simType || 'prepaid').trim().toLowerCase();
  const rawPaymentMethod = String(
    input?.paymentMethod || 'platform_wallet_request'
  ).trim();
  const paymentSenderMobile = normalizeDriveMobileNumber(
    input?.paymentSenderMobile
  );
  const paymentTransactionId = String(input?.paymentTransactionId || '').trim();
  const customerNote = String(input?.customerNote || '').trim();
  const idempotencyKey = String(input?.idempotencyKey || '').trim();

  if (!SAFE_ID_REGEX.test(offerId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_OFFER_ID',
        messageBn: 'নির্বাচিত অফার আইডি সঠিক নয়।',
      },
    };
  }

  if (!isValidDriveBdMobile(normalizedMobile)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_MOBILE_NUMBER',
        messageBn:
          'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন 017XXXXXXXX বা +88017XXXXXXXX)।',
      },
    };
  }

  if (rawSimType !== 'prepaid' && rawSimType !== 'postpaid') {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_SIM_TYPE',
        messageBn: 'অনুগ্রহ করে Prepaid অথবা Postpaid নির্বাচন করুন।',
      },
    };
  }

  if (
    !ALLOWED_PAYMENT_METHODS.includes(rawPaymentMethod as DrivePaymentMethod)
  ) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PAYMENT_METHOD',
        messageBn: 'নির্বাচিত পেমেন্ট মাধ্যম সঠিক নয়।',
      },
    };
  }
  const paymentMethod = rawPaymentMethod as DrivePaymentMethod;

  if (paymentMethod !== 'platform_wallet_request') {
    if (!isValidDriveBdMobile(paymentSenderMobile)) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_PAYMENT_SENDER',
          messageBn: 'পেমেন্ট প্রেরকের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন।',
        },
      };
    }
    if (paymentTransactionId.length < 4 || paymentTransactionId.length > 64) {
      return {
        statusCode: 400,
        body: {
          ok: false,
          errorCode: 'INVALID_TRANSACTION_ID',
          messageBn: 'সঠিক Transaction ID (TrxID) লিখুন।',
        },
      };
    }
  }

  if (!SAFE_IDEM_KEY_REGEX.test(idempotencyKey)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_IDEMPOTENCY_KEY',
        messageBn: 'অনুরোধের নিরাপত্তা টোকেন (Idempotency Key) সঠিক নয়।',
      },
    };
  }

  // Server-authoritative offer & operator lookup (NEVER trust client-supplied price)
  const offerRes = await adapter.getOfferById(offerId, idToken);
  if (!offerRes.ok) {
    const isQuota =
      offerRes.errorCode === 'HTTP_429' ||
      offerRes.errorCode === 'RESOURCE_EXHAUSTED';
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: isQuota ? 'QUOTA_EXCEEDED' : offerRes.errorCode || 'OFFER_LOOKUP_FAILED',
        messageBn: isQuota
          ? 'ডাটাবেসের দৈনিক রিড সীমা শেষ হয়েছে। পরে আবার চেষ্টা করুন।'
          : 'ডাটাবেস থেকে অফার যাচাই করা যায়নি।',
      },
    };
  }
  const offer = offerRes.offer;
  if (!offer) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'OFFER_NOT_FOUND',
        messageBn: 'নির্বাচিত ড্রাইভ অফারটি খুঁজে পাওয়া যায়নি।',
      },
    };
  }
  if (!offer.isActive) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'OFFER_INACTIVE',
        messageBn: 'এই ড্রাইভ অফারটি বর্তমানে নিষ্ক্রিয় রয়েছে, অর্ডার করা যাবে না।',
      },
    };
  }

  const opRes = await adapter.getOperatorById(offer.operatorId, idToken);
  if (!opRes.ok) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: opRes.errorCode || 'OPERATOR_LOOKUP_FAILED',
        messageBn: 'অপারেটরের অবস্থা যাচাই করা যায়নি।',
      },
    };
  }
  if (!opRes.operator || !opRes.operator.isActive) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'OPERATOR_INACTIVE',
        messageBn: 'এই অপারেটরের ড্রাইভ সেবা বর্তমানে বন্ধ রয়েছে।',
      },
    };
  }

  const selectedSimType = rawSimType as DriveOrderSimSelection;
  if (offer.simType !== 'both' && offer.simType !== selectedSimType) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'SIM_TYPE_MISMATCH',
        messageBn: `এই অফারটি শুধুমাত্র ${offer.simType === 'prepaid' ? 'Prepaid' : 'Postpaid'} সিমের জন্য প্রযোজ্য।`,
      },
    };
  }

  // Reject client price mismatch attempts explicitly while always authoring DB price
  if (
    input?.expectedPriceBdt !== undefined &&
    Math.abs(Number(input.expectedPriceBdt) - offer.sellingPriceBdt) > 0.01
  ) {
    return {
      statusCode: 409,
      body: {
        ok: false,
        errorCode: 'PRICE_CHANGED',
        messageBn: `অফারের মূল্য পরিবর্তন হয়েছে (৳${offer.sellingPriceBdt})। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।`,
      },
    };
  }

  // Duplicate / Idempotency lock verification
  const idemId = buildDriveOrderIdempotencyDocId(idempotencyKey);
  const fingerprint = computeDriveOrderFingerprint({
    ownerUid: callerUid,
    offerId: offer.offerId,
    customerMobile: normalizedMobile,
    simType: selectedSimType,
    paymentMethod,
  });

  const existingLockRes = await adapter.getIdempotencyLock(idemId, idToken);
  if (existingLockRes.ok && existingLockRes.lock) {
    if (existingLockRes.lock.actorUid !== callerUid) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'IDEMPOTENCY_CONFLICT',
          messageBn: 'অনুরোধের টোকেন দ্বন্দ্ব হয়েছে। আবার চেষ্টা করুন।',
        },
      };
    }
    if (existingLockRes.lock.requestFingerprint !== fingerprint) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
          messageBn: 'একই অনুরোধ টোকেনে ভিন্ন তথ্য পাঠানো হয়েছে। নতুন করে চেষ্টা করুন।',
        },
      };
    }
    const existingOrderRes = await adapter.getOrderById(
      existingLockRes.lock.orderId,
      idToken
    );
    if (existingOrderRes.ok && existingOrderRes.order) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          deduplicated: true,
          order: existingOrderRes.order,
          messageBn: 'আপনার ড্রাইভ অর্ডারটি ইতিমধ্যেই গৃহীত হয়েছে।',
        },
      };
    }
  }

  const nowIso = new Date().toISOString();
  const orderId = buildDriveOrderId();
  const paymentMethodLabelBn = DRIVE_PAYMENT_METHOD_LABELS_BN[paymentMethod];
  const paymentInfoParts = [paymentMethodLabelBn];
  if (paymentMethod !== 'platform_wallet_request') {
    paymentInfoParts.push(`প্রেরক: ${paymentSenderMobile}`);
    paymentInfoParts.push(`TrxID: ${paymentTransactionId}`);
  }
  if (customerNote) {
    paymentInfoParts.push(`নোট: ${customerNote.slice(0, 120)}`);
  }

  const initialHistoryEvent: DriveOrderStatusHistoryEvent = {
    status: 'Pending',
    previousStatus: 'None',
    note: 'ব্যবহারকারী কর্তৃক নতুন ড্রাইভ অফার অর্ডার সাবমিট করা হয়েছে।',
    changedByUid: callerUid,
    changedByEmail: callerEmail,
    actorRole: 'user',
    changedAt: nowIso,
  };

  const newOrder: DriveOrderRecord = {
    orderId,
    ownerUid: callerUid,
    ownerName: String(callerName || callerEmail || 'রিসেলার').trim().slice(0, 120),
    ownerEmail: callerEmail,
    customerMobile: normalizedMobile,
    operatorId: opRes.operator.operatorId,
    operatorNameSnapshot: opRes.operator.name,
    operatorLogoSnapshot: opRes.operator.logoUrl || offer.operatorLogoSnapshot,
    offerId: offer.offerId,
    offerNameSnapshot: offer.offerName,
    categorySnapshot: offer.category,
    internetAmountSnapshot: offer.internetAmount,
    minuteAmountSnapshot: offer.minuteAmount,
    smsAmountSnapshot: offer.smsAmount,
    validitySnapshot: offer.validity,
    cashbackSnapshot: offer.cashbackText,
    packageCodeSnapshot: offer.packageCode,
    descriptionSnapshot: offer.description,
    simType: selectedSimType,
    orderAmountBdt: offer.sellingPriceBdt,
    paymentMethod,
    paymentMethodLabelBn,
    paymentStatus: 'Pending',
    paymentInfoSnapshot: paymentInfoParts.join(' | ').slice(0, 300),
    status: 'Pending',
    statusHistory: [initialHistoryEvent],
    adminNote: '',
    idempotencyKey,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const idempotencyDoc: DriveOrderIdempotencyRecord = {
    idemId,
    actorUid: callerUid,
    orderId,
    offerId: offer.offerId,
    requestFingerprint: fingerprint,
    createdAt: nowIso,
  };

  const commitRes = await adapter.commitOrderAndIdempotency({
    order: newOrder,
    idempotency: idempotencyDoc,
    idToken,
  });

  if (!commitRes.ok) {
    if (commitRes.errorCode === 'DUPLICATE_IDEMPOTENCY') {
      const retryLock = await adapter.getIdempotencyLock(idemId, idToken);
      if (retryLock.ok && retryLock.lock) {
        const retryOrder = await adapter.getOrderById(
          retryLock.lock.orderId,
          idToken
        );
        if (retryOrder.ok && retryOrder.order) {
          return {
            statusCode: 200,
            body: {
              ok: true,
              deduplicated: true,
              order: retryOrder.order,
              messageBn: 'আপনার ড্রাইভ অর্ডারটি ইতিমধ্যেই গৃহীত হয়েছে।',
            },
          };
        }
      }
    }
    return {
      statusCode: commitRes.status >= 400 ? commitRes.status : 500,
      body: {
        ok: false,
        errorCode: commitRes.errorCode || 'ORDER_CREATE_FAILED',
        messageBn:
          commitRes.errorMessage || 'ড্রাইভ অর্ডার ডাটাবেসে সংরক্ষণ করা যায়নি।',
      },
    };
  }

  // Optional hook if official telecom API adapter is connected in future; never faked.
  if (providerAdapter && providerAdapter.isConfigured() && providerAdapter.submitDriveActivation) {
    try {
      await providerAdapter.submitDriveActivation({ order: newOrder });
    } catch {
      // Order stays safely in Pending queue for manual verification/retry
    }
  }

  return {
    statusCode: 201,
    body: {
      ok: true,
      order: newOrder,
      messageBn: `অর্ডার #${newOrder.orderId} সফলভাবে জমা হয়েছে!`,
    },
  };
}

export async function updateAuthoritativeDriveOrderStatus(params: {
  adminUid: string;
  adminEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: DriveOfferRestAdapter;
}): Promise<{ statusCode: number; body: DriveOrderStatusUpdateResponse }> {
  const { adminUid, adminEmail, idToken, input, adapter } = params;

  const orderId = String(input?.orderId || '').trim();
  const nextStatusRaw = String(input?.status || '').trim();
  const adminNote =
    input?.adminNote !== undefined
      ? String(input.adminNote || '').trim().slice(0, 1000)
      : undefined;

  if (!SAFE_ID_REGEX.test(orderId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_ORDER_ID',
        messageBn: 'অর্ডার আইডি সঠিক নয়।',
      },
    };
  }
  if (!DRIVE_ORDER_STATUSES.includes(nextStatusRaw as DriveOrderStatus)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_STATUS',
        messageBn:
          'স্ট্যাটাস অবশ্যই Pending, Processing, Completed, Failed অথবা Cancelled হতে হবে।',
      },
    };
  }
  const nextStatus = nextStatusRaw as DriveOrderStatus;

  const existingRes = await adapter.getOrderById(orderId, idToken);
  if (!existingRes.ok) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: existingRes.errorCode || 'ORDER_FETCH_FAILED',
        messageBn: 'ডাটাবেস থেকে অর্ডারের তথ্য লোড করা যায়নি।',
      },
    };
  }
  if (!existingRes.order) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'অর্ডারটি ডাটাবেসে পাওয়া যায়নি।',
      },
    };
  }

  const existing = existingRes.order;
  const nowIso = new Date().toISOString();
  const resolvedAdminNote =
    adminNote !== undefined ? adminNote : existing.adminNote || '';

  const nextHistoryEvent: DriveOrderStatusHistoryEvent = {
    status: nextStatus,
    previousStatus: existing.status,
    note:
      adminNote !== undefined && adminNote.length > 0
        ? adminNote
        : `অ্যাডমিন কর্তৃক স্ট্যাটাস "${existing.status}" থেকে "${nextStatus}"-এ পরিবর্তন করা হয়েছে।`,
    changedByUid: adminUid,
    changedByEmail: adminEmail,
    actorRole: 'admin',
    changedAt: nowIso,
  };

  const nextPaymentStatus: DriveOrderRecord['paymentStatus'] =
    nextStatus === 'Completed'
      ? 'Paid'
      : nextStatus === 'Failed'
        ? 'Failed'
        : nextStatus === 'Cancelled'
          ? 'Cancelled'
          : 'Pending';

  const updatedOrder: DriveOrderRecord = {
    ...existing,
    status: nextStatus,
    paymentStatus: nextPaymentStatus,
    adminNote: resolvedAdminNote,
    statusHistory: [...(existing.statusHistory || []), nextHistoryEvent],
    updatedAt: nowIso,
  };

  const writeRes = await adapter.updateOrderForAdmin({
    order: updatedOrder,
    idToken,
  });
  if (!writeRes.ok) {
    return {
      statusCode: writeRes.status >= 400 ? writeRes.status : 500,
      body: {
        ok: false,
        errorCode: writeRes.errorCode || 'ORDER_UPDATE_FAILED',
        messageBn:
          writeRes.errorMessage || 'অর্ডারের স্ট্যাটাস আপডেট করা যায়নি।',
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      order: updatedOrder,
      messageBn: `অর্ডার #${updatedOrder.orderId} এখন "${updatedOrder.status}" অবস্থায় রয়েছে।`,
    },
  };
}

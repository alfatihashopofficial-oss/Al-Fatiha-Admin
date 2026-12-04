import crypto from 'node:crypto';
import type { Firestore, Timestamp } from 'firebase-admin/firestore';
import type {
  WebsiteOrderCreateResponse,
  WebsiteOrderRecord,
  WebsiteOrderStatus,
  WebsiteOrderStatusUpdateResponse,
  WebsitePackageDeleteResponse,
  WebsitePackagePublicationStatus,
  WebsitePackageRecord,
  WebsitePackageSaveResponse,
} from '../types/websiteManagement.ts';

export interface WebsiteManagementRestAdapter {
  listPublishedPackages: (idToken?: string) => Promise<{
    ok: boolean;
    packages: WebsitePackageRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  listAllPackagesForAdmin?: (idToken?: string) => Promise<{
    ok: boolean;
    packages: WebsitePackageRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  getPackageById: (
    packageId: string,
    idToken?: string
  ) => Promise<{
    ok: boolean;
    pkg: WebsitePackageRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  upsertPackageForAdmin?: (params: {
    pkg: WebsitePackageRecord;
    isCreate: boolean;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
  deletePackageForAdmin?: (params: {
    packageId: string;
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
    order: WebsiteOrderRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  getIdempotencyLock: (
    idemId: string,
    idToken: string
  ) => Promise<{
    ok: boolean;
    lock: WebsiteOrderIdempotencyRecord | null;
    errorCode?: string;
    errorMessage?: string;
  }>;
  commitOrderAndIdempotency: (params: {
    order: WebsiteOrderRecord;
    idempotency: WebsiteOrderIdempotencyRecord;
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
    orders: WebsiteOrderRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  listAllOrdersForAdmin?: (idToken: string) => Promise<{
    ok: boolean;
    orders: WebsiteOrderRecord[];
    errorCode?: string;
    errorMessage?: string;
  }>;
  updateOrderForAdmin?: (params: {
    order: WebsiteOrderRecord;
    idToken: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    errorCode?: string;
    errorMessage?: string;
  }>;
}

export interface WebsiteOrderIdempotencyRecord {
  idemId: string;
  actorUid: string;
  orderId: string;
  packageId: string;
  requestFingerprint: string;
  createdAt: string;
}

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{2,128}$/;
const SAFE_IDEM_KEY_REGEX = /^[a-zA-Z0-9_-]{12,96}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

export function normalizeWebsiteOrderMobileNumber(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) {
    return digits.slice(2);
  }
  if (digits.length === 14 && digits.startsWith('008801')) {
    return digits.slice(4);
  }
  return digits;
}

export function isValidBdWebsiteMobile(mobile: string): boolean {
  return /^01[3-9]\d{8}$/.test(mobile);
}

export function normalizeWebsitePackageDoc(
  raw: Record<string, any> | null | undefined,
  fallbackPackageId?: string
): WebsitePackageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const packageId = String(raw.packageId || fallbackPackageId || '').trim();
  const name = String(raw.name || '').trim();
  const priceBdt = Number(raw.priceBdt);
  if (
    !SAFE_ID_REGEX.test(packageId) ||
    name.length < 2 ||
    !Number.isFinite(priceBdt) ||
    priceBdt <= 0
  ) {
    return null;
  }

  const rawFeatures = Array.isArray(raw.features) ? raw.features : [];
  const features = rawFeatures
    .map((f) => String(f || '').trim())
    .filter((f) => f.length > 0)
    .slice(0, 30);

  const rawPreviewImages = Array.isArray(raw.previewImages) ? raw.previewImages : [];
  const previewImages = rawPreviewImages
    .map((img) => String(img || '').trim())
    .filter((img) => img.length > 0)
    .slice(0, 10);

  const thumbnailImage = String(raw.thumbnailImage || previewImages[0] || '').trim();
  const pubStatus = String(raw.publicationStatus || '').trim();
  const publicationStatus: WebsitePackagePublicationStatus =
    pubStatus === 'published' || pubStatus === 'draft' || pubStatus === 'archived'
      ? pubStatus
      : 'draft';

  return {
    packageId,
    name,
    ...(typeof raw.slug === 'string' && raw.slug.trim() ? { slug: raw.slug.trim() } : {}),
    ...(typeof raw.category === 'string' && raw.category.trim() ? { category: raw.category.trim() } : {}),
    shortDescription: String(raw.shortDescription || '').trim(),
    description: String(raw.description || '').trim(),
    features,
    priceBdt: Math.round(priceBdt * 100) / 100,
    thumbnailImage,
    previewImages,
    ...(typeof raw.demoUrl === 'string' && raw.demoUrl.trim() ? { demoUrl: raw.demoUrl.trim() } : {}),
    ...(typeof raw.deliveryEstimateText === 'string' && raw.deliveryEstimateText.trim()
      ? { deliveryEstimateText: raw.deliveryEstimateText.trim() }
      : {}),
    publicationStatus,
    isEnabled: raw.isEnabled === true,
    sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : 0,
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

export function normalizeWebsiteOrderDoc(
  raw: Record<string, any> | null | undefined,
  fallbackOrderId?: string
): WebsiteOrderRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const orderId = String(raw.orderId || fallbackOrderId || '').trim();
  const ownerUid = String(raw.ownerUid || '').trim();
  const packageId = String(raw.packageId || '').trim();
  const price = Number(raw.packagePriceBdt);
  if (!orderId || !ownerUid || !packageId || !Number.isFinite(price) || price <= 0) {
    return null;
  }

  const rawStatus = String(raw.status || 'Pending').trim();
  const allowedStatuses: readonly WebsiteOrderStatus[] = [
    'Pending',
    'Confirmed',
    'In Progress',
    'Completed',
    'Cancelled',
  ];
  const status: WebsiteOrderStatus = allowedStatuses.includes(rawStatus as WebsiteOrderStatus)
    ? (rawStatus as WebsiteOrderStatus)
    : 'Pending';

  return {
    orderId,
    ownerUid,
    ownerEmail: String(raw.ownerEmail || '').trim(),
    customerName: String(raw.customerName || '').trim(),
    mobileNumber: String(raw.mobileNumber || '').trim(),
    ...(typeof raw.email === 'string' && raw.email.trim() ? { email: raw.email.trim() } : {}),
    businessName: String(raw.businessName || '').trim(),
    businessType: String(raw.businessType || '').trim(),
    packageId,
    packageNameSnapshot: String(raw.packageNameSnapshot || '').trim(),
    packagePriceBdt: Math.round(price * 100) / 100,
    ...(typeof raw.notes === 'string' && raw.notes.trim() ? { notes: raw.notes.trim() } : {}),
    status,
    idempotencyKey: String(raw.idempotencyKey || '').trim(),
    ...(typeof raw.adminNote === 'string' && raw.adminNote.trim()
      ? { adminNote: raw.adminNote.trim() }
      : {}),
    ...(typeof raw.assignedDeveloperNote === 'string' && raw.assignedDeveloperNote.trim()
      ? { assignedDeveloperNote: raw.assignedDeveloperNote.trim() }
      : {}),
    createdAt: toIsoStringSafe(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoStringSafe(raw.updatedAt) || new Date(0).toISOString(),
  };
}

export function sortWebsitePackages(packages: WebsitePackageRecord[]): WebsitePackageRecord[] {
  return [...packages].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

export function sortWebsiteOrdersNewestFirst(orders: WebsiteOrderRecord[]): WebsiteOrderRecord[] {
  return [...orders].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function buildWebsitePackageId(): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `WEBPKG-${Date.now().toString(36).toUpperCase()}-${rand}`;
}

export function buildWebsiteOrderId(): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `WEB-${yyyy}${mm}${dd}-${rand}`;
}

export function buildWebsiteOrderIdempotencyDocId(idempotencyKey: string): string {
  return `WEBIDEM-${idempotencyKey}`;
}

export function computeWebsiteOrderFingerprint(params: {
  ownerUid: string;
  packageId: string;
  customerName: string;
  mobileNumber: string;
  businessName: string;
  businessType: string;
}): string {
  const canonical = [
    params.ownerUid.trim(),
    params.packageId.trim(),
    params.customerName.trim().toLowerCase(),
    params.mobileNumber.trim(),
    params.businessName.trim().toLowerCase(),
    params.businessType.trim().toLowerCase(),
  ].join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 64);
}

export function buildAdminFirestoreWebsiteAdapter(
  adminFirestore: Firestore
): WebsiteManagementRestAdapter {
  return {
    async listPublishedPackages() {
      try {
        const snap = await adminFirestore
          .collection('websitePackages')
          .where('publicationStatus', '==', 'published')
          .where('isEnabled', '==', true)
          .get();
        const items: WebsitePackageRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeWebsitePackageDoc(docSnap.data(), docSnap.id);
          if (parsed && parsed.publicationStatus === 'published' && parsed.isEnabled) {
            items.push(parsed);
          }
        }
        return { ok: true, packages: sortWebsitePackages(items) };
      } catch (err: any) {
        return {
          ok: false,
          packages: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query websitePackages',
        };
      }
    },

    async listAllPackagesForAdmin() {
      try {
        const snap = await adminFirestore.collection('websitePackages').get();
        const items: WebsitePackageRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeWebsitePackageDoc(docSnap.data(), docSnap.id);
          if (parsed) {
            items.push(parsed);
          }
        }
        return { ok: true, packages: sortWebsitePackages(items) };
      } catch (err: any) {
        return {
          ok: false,
          packages: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query all websitePackages',
        };
      }
    },

    async getPackageById(packageId: string) {
      try {
        const snap = await adminFirestore.collection('websitePackages').doc(packageId).get();
        if (!snap.exists) {
          return { ok: true, pkg: null };
        }
        return { ok: true, pkg: normalizeWebsitePackageDoc(snap.data(), snap.id) };
      } catch (err: any) {
        return {
          ok: false,
          pkg: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to read websitePackage',
        };
      }
    },

    async upsertPackageForAdmin({ pkg }) {
      try {
        await adminFirestore.collection('websitePackages').doc(pkg.packageId).set(pkg);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_UPSERT_FAILED'),
          errorMessage: err?.message || 'Unable to save websitePackage',
        };
      }
    },

    async deletePackageForAdmin({ packageId }) {
      try {
        await adminFirestore.collection('websitePackages').doc(packageId).delete();
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_DELETE_FAILED'),
          errorMessage: err?.message || 'Unable to delete websitePackage',
        };
      }
    },

    async getOrderById(orderId: string) {
      try {
        const snap = await adminFirestore.collection('websiteOrders').doc(orderId).get();
        if (!snap.exists) {
          return { ok: true, order: null };
        }
        return { ok: true, order: normalizeWebsiteOrderDoc(snap.data(), snap.id) };
      } catch (err: any) {
        return {
          ok: false,
          order: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to read websiteOrder',
        };
      }
    },

    async getIdempotencyLock(idemId: string) {
      try {
        const snap = await adminFirestore.collection('websiteOrderIdempotency').doc(idemId).get();
        if (!snap.exists) {
          return { ok: true, lock: null };
        }
        const raw = snap.data() as Record<string, any>;
        return {
          ok: true,
          lock: {
            idemId: String(raw.idemId || snap.id),
            actorUid: String(raw.actorUid || ''),
            orderId: String(raw.orderId || ''),
            packageId: String(raw.packageId || ''),
            requestFingerprint: String(raw.requestFingerprint || ''),
            createdAt: toIsoStringSafe(raw.createdAt),
          },
        };
      } catch (err: any) {
        return {
          ok: false,
          lock: null,
          errorCode: String(err?.code || 'ADMIN_GET_FAILED'),
          errorMessage: err?.message || 'Unable to read websiteOrderIdempotency',
        };
      }
    },

    async commitOrderAndIdempotency({ order, idempotency }) {
      try {
        await adminFirestore.runTransaction(async (tx) => {
          const pkgRef = adminFirestore.collection('websitePackages').doc(order.packageId);
          const idemRef = adminFirestore.collection('websiteOrderIdempotency').doc(idempotency.idemId);
          const orderRef = adminFirestore.collection('websiteOrders').doc(order.orderId);

          const [pkgSnap, idemSnap, orderSnap] = await Promise.all([
            tx.get(pkgRef),
            tx.get(idemRef),
            tx.get(orderRef),
          ]);

          if (!pkgSnap.exists) {
            throw new Error('PACKAGE_NOT_FOUND');
          }
          const livePkg = normalizeWebsitePackageDoc(pkgSnap.data(), pkgSnap.id);
          if (!livePkg || livePkg.publicationStatus !== 'published' || !livePkg.isEnabled) {
            throw new Error('PACKAGE_UNAVAILABLE');
          }
          if (livePkg.priceBdt !== order.packagePriceBdt) {
            throw new Error(`PACKAGE_PRICE_MISMATCH:${livePkg.priceBdt}`);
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
        if (msg === 'PACKAGE_NOT_FOUND') {
          return { ok: false, status: 404, errorCode: 'PACKAGE_NOT_FOUND', errorMessage: 'Package does not exist' };
        }
        if (msg === 'PACKAGE_UNAVAILABLE') {
          return { ok: false, status: 403, errorCode: 'PACKAGE_UNAVAILABLE', errorMessage: 'Package is disabled or unpublished' };
        }
        if (msg.startsWith('PACKAGE_PRICE_MISMATCH:')) {
          return { ok: false, status: 409, errorCode: 'PACKAGE_PRICE_MISMATCH', errorMessage: msg };
        }
        if (msg === 'DUPLICATE_IDEMPOTENCY' || msg === 'ORDER_ID_COLLISION') {
          return { ok: false, status: 409, errorCode: msg, errorMessage: msg };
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
          .collection('websiteOrders')
          .where('ownerUid', '==', ownerUid)
          .get();
        const items: WebsiteOrderRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeWebsiteOrderDoc(docSnap.data(), docSnap.id);
          if (parsed && parsed.ownerUid === ownerUid) {
            items.push(parsed);
          }
        }
        return { ok: true, orders: sortWebsiteOrdersNewestFirst(items) };
      } catch (err: any) {
        return {
          ok: false,
          orders: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query websiteOrders',
        };
      }
    },

    async listAllOrdersForAdmin() {
      try {
        const snap = await adminFirestore.collection('websiteOrders').get();
        const items: WebsiteOrderRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeWebsiteOrderDoc(docSnap.data(), docSnap.id);
          if (parsed) {
            items.push(parsed);
          }
        }
        return { ok: true, orders: sortWebsiteOrdersNewestFirst(items) };
      } catch (err: any) {
        return {
          ok: false,
          orders: [],
          errorCode: String(err?.code || 'ADMIN_QUERY_FAILED'),
          errorMessage: err?.message || 'Unable to query all websiteOrders',
        };
      }
    },

    async updateOrderForAdmin({ order }) {
      try {
        await adminFirestore.collection('websiteOrders').doc(order.orderId).set(order);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return {
          ok: false,
          status: 500,
          errorCode: String(err?.code || 'ADMIN_UPDATE_FAILED'),
          errorMessage: err?.message || 'Unable to update websiteOrder',
        };
      }
    },
  };
}

export async function placeAuthoritativeWebsiteOrder(params: {
  callerUid: string;
  callerEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: WebsiteManagementRestAdapter;
}): Promise<{ statusCode: number; body: WebsiteOrderCreateResponse }> {
  const { callerUid, callerEmail, idToken, input, adapter } = params;

  if (!callerUid || !SAFE_ID_REGEX.test(callerUid)) {
    return {
      statusCode: 401,
      body: {
        ok: false,
        errorCode: 'UNAUTHORIZED',
        messageBn: 'অর্ডার করার জন্য অনুগ্রহ করে প্রথমে লগইন করুন।',
      },
    };
  }

  const customerName = String(input?.customerName || '').trim();
  const normalizedMobile = normalizeWebsiteOrderMobileNumber(input?.mobileNumber);
  const email = String(input?.email || '').trim();
  const businessName = String(input?.businessName || '').trim();
  const businessType = String(input?.businessType || '').trim();
  const packageId = String(input?.packageId || '').trim();
  const websiteDescription = String(input?.websiteDescription || '').trim();
  const rawNotes = String(input?.notes || '').trim();
  const idempotencyKey = String(input?.idempotencyKey || '').trim();

  // Merge websiteDescription and additional notes cleanly if websiteDescription is provided separately
  const combinedNotes = websiteDescription
    ? rawNotes && !rawNotes.includes(websiteDescription)
      ? `ওয়েবসাইটের বিবরণ: ${websiteDescription}\nঅতিরিক্ত রিকোয়ারমেন্ট: ${rawNotes}`
      : rawNotes || `ওয়েবসাইটের বিবরণ: ${websiteDescription}`
    : rawNotes;

  const notes = combinedNotes.trim();

  // Client price fields are NEVER trusted; if provided, only checked to detect stale client view or tampering.
  const rawExpectedPrice =
    input?.expectedPriceBdt !== undefined
      ? input.expectedPriceBdt
      : input?.packagePriceBdt !== undefined
      ? input.packagePriceBdt
      : input?.priceBdt;

  if (customerName.length < 2 || customerName.length > 120) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_CUSTOMER_NAME',
        messageBn: 'অনুগ্রহ করে সঠিক গ্রাহকের নাম লিখুন (সর্বনিম্ন ২ অক্ষর)।',
      },
    };
  }

  if (!isValidBdWebsiteMobile(normalizedMobile)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_MOBILE_NUMBER',
        messageBn: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।',
      },
    };
  }

  if (email && (!EMAIL_REGEX.test(email) || email.length > 160)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_EMAIL',
        messageBn: 'ইমেইল ঠিকানা সঠিক ফরম্যাটে দিন অথবা খালি রাখুন।',
      },
    };
  }

  if (businessName.length < 2 || businessName.length > 160) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_BUSINESS_NAME',
        messageBn: 'আপনার ব্যবসার নাম লিখুন (সর্বনিম্ন ২ অক্ষর)।',
      },
    };
  }

  if (businessType.length < 2 || businessType.length > 120) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_BUSINESS_TYPE',
        messageBn: 'ব্যবসার ধরন বা ক্যাটাগরি নির্বাচন করুন।',
      },
    };
  }

  if (!SAFE_ID_REGEX.test(packageId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'নির্বাচিত ওয়েবসাইট প্যাকেজ আইডি সঠিক নয়।',
      },
    };
  }

  if (notes.length > 1500) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'NOTES_TOO_LONG',
        messageBn: 'ওয়েবসাইটের বিবরণ ও অতিরিক্ত রিকোয়ারমেন্ট ১৫০০ অক্ষরের মধ্যে সীমাবদ্ধ রাখুন।',
      },
    };
  }

  if (!SAFE_IDEM_KEY_REGEX.test(idempotencyKey)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_IDEMPOTENCY_KEY',
        messageBn: 'ডুপ্লিকেট সুরক্ষা কী (Idempotency Key) সঠিক নয়। অনুগ্রহ করে ফর্মটি রিলোড করে চেষ্টা করুন।',
      },
    };
  }

  const idemId = buildWebsiteOrderIdempotencyDocId(idempotencyKey);
  const requestFingerprint = computeWebsiteOrderFingerprint({
    ownerUid: callerUid,
    packageId,
    customerName,
    mobileNumber: normalizedMobile,
    businessName,
    businessType,
  });

  // 1. Check idempotency lock first to prevent duplicate order creation
  const existingLockRes = await adapter.getIdempotencyLock(idemId, idToken);
  if (existingLockRes.ok && existingLockRes.lock) {
    const lock = existingLockRes.lock;
    if (lock.actorUid !== callerUid || lock.requestFingerprint !== requestFingerprint) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'IDEMPOTENCY_CONFLICT',
          messageBn: 'এই রিকোয়েস্ট কী দিয়ে ভিন্ন তথ্যের একটি অর্ডার ইতিমধ্যেই প্রক্রিয়াকৃত হয়েছে।',
        },
      };
    }

    const existingOrderRes = await adapter.getOrderById(lock.orderId, idToken);
    if (existingOrderRes.ok && existingOrderRes.order) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          deduplicated: true,
          messageBn: `আপনার অর্ডারটি (${existingOrderRes.order.orderId}) ইতিমধ্যেই সফলভাবে সংরক্ষিত রয়েছে।`,
          order: existingOrderRes.order,
        },
      };
    }
  }

  // 2. Fetch authoritative package from database
  const pkgRes = await adapter.getPackageById(packageId, idToken);
  if (!pkgRes.ok) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: pkgRes.errorCode || 'DATABASE_UNAVAILABLE',
        messageBn: 'ডাটাবেস থেকে প্যাকেজের মূল্য যাচাই করা সম্ভব হয়নি। অনুগ্রহ করে একটু পরে আবার চেষ্টা করুন।',
      },
    };
  }

  const pkg = pkgRes.pkg;
  if (!pkg) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'PACKAGE_NOT_FOUND',
        messageBn: 'নির্বাচিত ওয়েবসাইট প্যাকেজটি ডাটাবেসে পাওয়া যায়নি।',
      },
    };
  }

  if (pkg.publicationStatus !== 'published' || !pkg.isEnabled) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'PACKAGE_UNAVAILABLE',
        messageBn: 'এই ওয়েবসাইট প্যাকেজটি বর্তমানে নিষ্ক্রিয় বা অপ্রকাশিত রয়েছে, তাই নতুন অর্ডার গ্রহণ করা যাচ্ছে না।',
      },
    };
  }

  // 3. Reject client-tampered or stale price mismatches against live database price
  if (rawExpectedPrice !== undefined && rawExpectedPrice !== null && String(rawExpectedPrice).trim() !== '') {
    const parsedExpectedPrice = Number(rawExpectedPrice);
    if (
      !Number.isFinite(parsedExpectedPrice) ||
      Math.round(parsedExpectedPrice * 100) !== Math.round(pkg.priceBdt * 100)
    ) {
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'PACKAGE_PRICE_MISMATCH',
          latestPriceBdt: pkg.priceBdt,
          messageBn: `প্যাকেজের মূল্য ডাটাবেস মূল্যের (৳${pkg.priceBdt}) সাথে মেলেনি। অনুগ্রহ করে আপডেটেড মূল্য দেখে পুনরায় অর্ডার কনফার্ম করুন।`,
        },
      };
    }
  }

  // 4. Construct server-authoritative WebsiteOrder with locked price and Pending status
  // Client-supplied status is strictly ignored — new orders ALWAYS start as 'Pending'.
  const nowIso = new Date().toISOString();
  const orderId = buildWebsiteOrderId();
  const orderRecord: WebsiteOrderRecord = {
    orderId,
    ownerUid: callerUid,
    ownerEmail: callerEmail || email || '',
    customerName,
    mobileNumber: normalizedMobile,
    ...(email ? { email } : {}),
    businessName,
    businessType,
    packageId: pkg.packageId,
    packageNameSnapshot: pkg.name,
    packagePriceBdt: pkg.priceBdt,
    ...(notes ? { notes } : {}),
    status: 'Pending',
    idempotencyKey,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const idemRecord: WebsiteOrderIdempotencyRecord = {
    idemId,
    actorUid: callerUid,
    orderId,
    packageId: pkg.packageId,
    requestFingerprint,
    createdAt: nowIso,
  };

  const commitRes = await adapter.commitOrderAndIdempotency({
    order: orderRecord,
    idempotency: idemRecord,
    idToken,
  });

  if (!commitRes.ok) {
    if (commitRes.errorCode === 'PACKAGE_PRICE_MISMATCH') {
      const latestStr = String(commitRes.errorMessage || '').split(':')[1];
      const latestPriceBdt = Number(latestStr) || pkg.priceBdt;
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'PACKAGE_PRICE_MISMATCH',
          latestPriceBdt,
          messageBn: `প্যাকেজের মূল্য পরিবর্তিত হয়েছে (বর্তমান মূল্য: ৳${latestPriceBdt})।`,
        },
      };
    }
    if (commitRes.errorCode === 'PACKAGE_UNAVAILABLE') {
      return {
        statusCode: 403,
        body: {
          ok: false,
          errorCode: 'PACKAGE_UNAVAILABLE',
          messageBn: 'প্যাকেজটি বর্তমানে নিষ্ক্রিয় রয়েছে, অর্ডার গ্রহণ করা যাচ্ছে না।',
        },
      };
    }
    if (commitRes.errorCode === 'DUPLICATE_IDEMPOTENCY' || commitRes.status === 409) {
      const recheck = await adapter.getIdempotencyLock(idemId, idToken);
      if (
        recheck.ok &&
        recheck.lock &&
        recheck.lock.actorUid === callerUid &&
        recheck.lock.requestFingerprint === requestFingerprint
      ) {
        const existingOrderRes = await adapter.getOrderById(recheck.lock.orderId, idToken);
        if (existingOrderRes.ok && existingOrderRes.order) {
          return {
            statusCode: 200,
            body: {
              ok: true,
              deduplicated: true,
              messageBn: `আপনার অর্ডারটি (${existingOrderRes.order.orderId}) ইতিমধ্যেই সফলভাবে সংরক্ষিত রয়েছে।`,
              order: existingOrderRes.order,
            },
          };
        }
      }
      return {
        statusCode: 409,
        body: {
          ok: false,
          errorCode: 'DUPLICATE_ORDER_BLOCKED',
          messageBn: 'ডুপ্লিকেট অর্ডার সাবমিশন ব্লক করা হয়েছে।',
        },
      };
    }

    return {
      statusCode: commitRes.status >= 400 && commitRes.status < 600 ? commitRes.status : 500,
      body: {
        ok: false,
        errorCode: commitRes.errorCode || 'ORDER_COMMIT_FAILED',
        messageBn: commitRes.errorMessage || 'অর্ডার ডাটাবেসে সংরক্ষণ করতে সমস্যা হয়েছে।',
      },
    };
  }

  return {
    statusCode: 201,
    body: {
      ok: true,
      deduplicated: false,
      messageBn: `অভিনন্দন! আপনার ওয়েবসাইট অর্ডার (${orderId}) সফলভাবে সাবমিট হয়েছে।`,
      order: orderRecord,
    },
  };
}

/**
 * Admin-only authoritative Website Package Create / Update handler.
 * Enforces all schema and volumetric constraints matching firestore.rules `isValidWebsitePackage`.
 */
export async function saveAuthoritativeWebsitePackage(params: {
  adminUid: string;
  adminEmail: string;
  idToken: string;
  input: Record<string, any>;
  adapter: WebsiteManagementRestAdapter;
}): Promise<{ statusCode: number; body: WebsitePackageSaveResponse }> {
  const { adminUid, adminEmail, idToken, input, adapter } = params;

  if (!adminUid || !SAFE_ID_REGEX.test(adminUid)) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'ADMIN_REQUIRED',
        messageBn: 'শুধুমাত্র অনুমোদিত অ্যাডমিন ওয়েবসাইট প্যাকেজ তৈরি বা সম্পাদনা করতে পারবেন।',
      },
    };
  }

  const rawPackageId = String(input?.packageId || '').trim();
  const packageId = rawPackageId ? rawPackageId : buildWebsitePackageId();
  if (!SAFE_ID_REGEX.test(packageId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'প্যাকেজ আইডি সঠিক ফরম্যাটে নেই।',
      },
    };
  }

  const name = String(input?.name || '').trim();
  if (name.length < 2 || name.length > 160) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_NAME',
        messageBn: 'প্যাকেজের নাম ২ থেকে ১৬০ অক্ষরের মধ্যে হতে হবে।',
      },
    };
  }

  const shortDescription = String(input?.shortDescription || '').trim();
  if (shortDescription.length < 2 || shortDescription.length > 400) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_SHORT_DESCRIPTION',
        messageBn: 'সংক্ষিপ্ত বিবরণ ২ থেকে ৪০০ অক্ষরের মধ্যে হতে হবে।',
      },
    };
  }

  const description = String(input?.description || shortDescription).trim();
  if (description.length < 2 || description.length > 5000) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_DESCRIPTION',
        messageBn: 'বিস্তারিত বিবরণ ২ থেকে ৫০০০ অক্ষরের মধ্যে হতে হবে।',
      },
    };
  }

  const priceBdt = Number(input?.priceBdt);
  if (!Number.isFinite(priceBdt) || priceBdt <= 0 || priceBdt > 50000000) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PRICE',
        messageBn: 'প্যাকেজের মূল্য অবশ্যই ০ টাকার বেশি হতে হবে।',
      },
    };
  }

  const rawFeatures = Array.isArray(input?.features) ? input.features : [];
  const features = rawFeatures
    .map((f: unknown) => String(f || '').trim())
    .filter((f: string) => f.length > 0)
    .slice(0, 30);

  const rawPreviewImages = Array.isArray(input?.previewImages) ? input.previewImages : [];
  const previewImages = rawPreviewImages
    .map((u: unknown) => String(u || '').trim())
    .filter((u: string) => u.length > 0)
    .slice(0, 10);

  const thumbnailImage = String(input?.thumbnailImage || previewImages[0] || '').trim();
  if (thumbnailImage.length > 900000) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'IMAGE_TOO_LARGE',
        messageBn: 'থাম্বনেইল ইমেজের আকার অনুমোদিত সীমার চেয়ে বড়।',
      },
    };
  }

  const rawPubStatus = String(input?.publicationStatus || 'published').trim();
  const publicationStatus: WebsitePackagePublicationStatus =
    rawPubStatus === 'published' || rawPubStatus === 'draft' || rawPubStatus === 'archived'
      ? rawPubStatus
      : 'draft';

  const isEnabled = input?.isEnabled !== undefined ? Boolean(input.isEnabled) : publicationStatus === 'published';
  const sortOrder = Number.isFinite(Number(input?.sortOrder))
    ? Math.max(-10000, Math.min(1000000, Math.round(Number(input.sortOrder))))
    : 0;

  const slug = typeof input?.slug === 'string' && input.slug.trim() ? input.slug.trim().slice(0, 160) : '';
  const category =
    typeof input?.category === 'string' && input.category.trim() ? input.category.trim().slice(0, 100) : '';
  const demoUrl =
    typeof input?.demoUrl === 'string' && input.demoUrl.trim() ? input.demoUrl.trim().slice(0, 500) : '';
  const deliveryEstimateText =
    typeof input?.deliveryEstimateText === 'string' && input.deliveryEstimateText.trim()
      ? input.deliveryEstimateText.trim().slice(0, 120)
      : '';

  const existingRes = await adapter.getPackageById(packageId, idToken);
  const existingPkg = existingRes.ok ? existingRes.pkg : null;
  const nowIso = new Date().toISOString();

  const pkgRecord: WebsitePackageRecord = {
    packageId,
    name,
    ...(slug ? { slug } : {}),
    ...(category ? { category } : {}),
    shortDescription,
    description,
    features,
    priceBdt: Math.round(priceBdt * 100) / 100,
    thumbnailImage,
    previewImages: previewImages.length > 0 ? previewImages : thumbnailImage ? [thumbnailImage] : [],
    ...(demoUrl ? { demoUrl } : {}),
    ...(deliveryEstimateText ? { deliveryEstimateText } : {}),
    publicationStatus,
    isEnabled,
    sortOrder,
    updatedByUid: adminUid.slice(0, 128),
    ...(adminEmail ? { updatedByEmail: adminEmail.slice(0, 160) } : {}),
    createdAt: existingPkg?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (!adapter.upsertPackageForAdmin) {
    return {
      statusCode: 501,
      body: {
        ok: false,
        errorCode: 'ADAPTER_NOT_IMPLEMENTED',
        messageBn: 'সার্ভার অ্যাডাপ্টারে প্যাকেজ সংরক্ষণ সুবিধা সক্রিয় নেই।',
      },
    };
  }

  const saveRes = await adapter.upsertPackageForAdmin({
    pkg: pkgRecord,
    isCreate: !existingPkg,
    idToken,
  });

  if (!saveRes.ok) {
    return {
      statusCode: saveRes.status >= 400 && saveRes.status < 600 ? saveRes.status : 500,
      body: {
        ok: false,
        errorCode: saveRes.errorCode || 'PACKAGE_SAVE_FAILED',
        messageBn: saveRes.errorMessage || 'ওয়েবসাইট প্যাকেজ ডাটাবেসে সংরক্ষণ করা যায়নি।',
      },
    };
  }

  return {
    statusCode: existingPkg ? 200 : 201,
    body: {
      ok: true,
      messageBn: existingPkg
        ? `প্যাকেজ "${pkgRecord.name}" সফলভাবে আপডেট হয়েছে।`
        : `নতুন প্যাকেজ "${pkgRecord.name}" সফলভাবে তৈরি হয়েছে।`,
      package: pkgRecord,
    },
  };
}

/**
 * Admin-only safe delete of a Website Package.
 * Deletes ONLY from `websitePackages/{packageId}` while keeping all historical `websiteOrders` intact.
 */
export async function deleteAuthoritativeWebsitePackage(params: {
  adminUid: string;
  packageId: string;
  idToken: string;
  adapter: WebsiteManagementRestAdapter;
}): Promise<{ statusCode: number; body: WebsitePackageDeleteResponse }> {
  const { adminUid, packageId, idToken, adapter } = params;

  if (!adminUid || !SAFE_ID_REGEX.test(adminUid)) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'ADMIN_REQUIRED',
        messageBn: 'শুধুমাত্র অনুমোদিত অ্যাডমিন প্যাকেজ মুছে ফেলতে পারবেন।',
      },
    };
  }

  const cleanPackageId = String(packageId || '').trim();
  if (!SAFE_ID_REGEX.test(cleanPackageId)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_PACKAGE_ID',
        messageBn: 'প্যাকেজ আইডি সঠিক নয়।',
      },
    };
  }

  if (!adapter.deletePackageForAdmin) {
    return {
      statusCode: 501,
      body: {
        ok: false,
        errorCode: 'ADAPTER_NOT_IMPLEMENTED',
        messageBn: 'সার্ভার অ্যাডাপ্টারে প্যাকেজ ডিলিট সুবিধা সক্রিয় নেই।',
      },
    };
  }

  const delRes = await adapter.deletePackageForAdmin({
    packageId: cleanPackageId,
    idToken,
  });

  if (!delRes.ok) {
    return {
      statusCode: delRes.status >= 400 && delRes.status < 600 ? delRes.status : 500,
      body: {
        ok: false,
        errorCode: delRes.errorCode || 'PACKAGE_DELETE_FAILED',
        messageBn: delRes.errorMessage || 'প্যাকেজটি মুছে ফেলা যায়নি।',
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      deletedPackageId: cleanPackageId,
      messageBn: 'প্যাকেজটি সফলভাবে মুছে ফেলা হয়েছে (বিদ্যমান অর্ডার হিস্ট্রি অক্ষত রয়েছে)।',
    },
  };
}

/**
 * Admin-only Order Status & Note update handler.
 * Strictly preserves immutable fields (`orderId`, `ownerUid`, `packageId`, `packagePriceBdt`, `idempotencyKey`, `createdAt`).
 */
export async function updateAuthoritativeWebsiteOrderStatus(params: {
  adminUid: string;
  idToken: string;
  input: Record<string, any>;
  adapter: WebsiteManagementRestAdapter;
}): Promise<{ statusCode: number; body: WebsiteOrderStatusUpdateResponse }> {
  const { adminUid, idToken, input, adapter } = params;

  if (!adminUid || !SAFE_ID_REGEX.test(adminUid)) {
    return {
      statusCode: 403,
      body: {
        ok: false,
        errorCode: 'ADMIN_REQUIRED',
        messageBn: 'শুধুমাত্র অনুমোদিত অ্যাডমিন অর্ডারের স্ট্যাটাস পরিবর্তন করতে পারবেন।',
      },
    };
  }

  const orderId = String(input?.orderId || '').trim();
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

  const rawStatus = String(input?.status || '').trim();
  const allowedStatuses: readonly WebsiteOrderStatus[] = [
    'Pending',
    'Confirmed',
    'In Progress',
    'Completed',
    'Cancelled',
  ];
  if (!allowedStatuses.includes(rawStatus as WebsiteOrderStatus)) {
    return {
      statusCode: 400,
      body: {
        ok: false,
        errorCode: 'INVALID_ORDER_STATUS',
        messageBn: 'অর্ডারের স্ট্যাটাস অবশ্যই Pending, Confirmed, In Progress, Completed অথবা Cancelled হতে হবে।',
      },
    };
  }
  const nextStatus = rawStatus as WebsiteOrderStatus;

  const existingOrderRes = await adapter.getOrderById(orderId, idToken);
  if (!existingOrderRes.ok) {
    return {
      statusCode: 503,
      body: {
        ok: false,
        errorCode: existingOrderRes.errorCode || 'ORDER_FETCH_FAILED',
        messageBn: 'ডাটাবেস থেকে অর্ডারের তথ্য লোড করা যায়নি।',
      },
    };
  }

  const existingOrder = existingOrderRes.order;
  if (!existingOrder) {
    return {
      statusCode: 404,
      body: {
        ok: false,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'অর্ডারটি ডাটাবেসে পাওয়া যায়নি।',
      },
    };
  }

  const adminNote =
    input?.adminNote !== undefined
      ? String(input.adminNote || '').trim().slice(0, 1000)
      : existingOrder.adminNote || '';
  const assignedDeveloperNote =
    input?.assignedDeveloperNote !== undefined
      ? String(input.assignedDeveloperNote || '').trim().slice(0, 1000)
      : existingOrder.assignedDeveloperNote || '';

  const updatedOrder: WebsiteOrderRecord = {
    orderId: existingOrder.orderId,
    ownerUid: existingOrder.ownerUid,
    ownerEmail: existingOrder.ownerEmail,
    customerName: existingOrder.customerName,
    mobileNumber: existingOrder.mobileNumber,
    ...(existingOrder.email ? { email: existingOrder.email } : {}),
    businessName: existingOrder.businessName,
    businessType: existingOrder.businessType,
    packageId: existingOrder.packageId,
    packageNameSnapshot: existingOrder.packageNameSnapshot,
    packagePriceBdt: existingOrder.packagePriceBdt,
    ...(existingOrder.notes ? { notes: existingOrder.notes } : {}),
    status: nextStatus,
    idempotencyKey: existingOrder.idempotencyKey,
    ...(adminNote ? { adminNote } : {}),
    ...(assignedDeveloperNote ? { assignedDeveloperNote } : {}),
    createdAt: existingOrder.createdAt,
    updatedAt: new Date().toISOString(),
  };

  if (!adapter.updateOrderForAdmin) {
    return {
      statusCode: 501,
      body: {
        ok: false,
        errorCode: 'ADAPTER_NOT_IMPLEMENTED',
        messageBn: 'সার্ভার অ্যাডাপ্টারে অর্ডার আপডেট সুবিধা সক্রিয় নেই।',
      },
    };
  }

  const updateRes = await adapter.updateOrderForAdmin({
    order: updatedOrder,
    idToken,
  });

  if (!updateRes.ok) {
    return {
      statusCode: updateRes.status >= 400 && updateRes.status < 600 ? updateRes.status : 500,
      body: {
        ok: false,
        errorCode: updateRes.errorCode || 'ORDER_UPDATE_FAILED',
        messageBn: updateRes.errorMessage || 'অর্ডারের স্ট্যাটাস আপডেট করা যায়নি।',
      },
    };
  }

  return {
    statusCode: 200,
    body: {
      ok: true,
      messageBn: `অর্ডার (${updatedOrder.orderId})-এর স্ট্যাটাস "${nextStatus}"-এ আপডেট করা হয়েছে।`,
      order: updatedOrder,
    },
  };
}

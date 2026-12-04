import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  setDoc,
  startAfter,
  where,
} from 'firebase/firestore';
import {
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  isQuotaCircuitOpen,
  tripQuotaCircuitBreaker,
} from './firebaseClient';
import { isCurrentFirebaseUserVerifiedSuperAdmin } from './adminService';
import {
  CursorPageResult,
  normalizeSafePageSize,
  RequestCoalescer,
  sliceCursorPageDocs,
  TtlReadCache,
} from '../utils/firestoreReadOptimizer';
import type {
  MyWebsiteOrdersResponse,
  WebsiteOrderCreateInput,
  WebsiteOrderCreateResponse,
  WebsiteOrderRecord,
  WebsiteOrderStatusUpdateInput,
  WebsiteOrderStatusUpdateResponse,
  WebsitePackageDeleteResponse,
  WebsitePackageRecord,
  WebsitePackageSaveInput,
  WebsitePackageSaveResponse,
  WebsitePackagesListResponse,
} from '../types/websiteManagement';

export const WEBSITE_PACKAGES_COLLECTION = 'websitePackages';
export const WEBSITE_ORDERS_COLLECTION = 'websiteOrders';

const websitePackagesPublicCache = new TtlReadCache<WebsitePackageRecord[]>({
  defaultTtlMs: 60_000,
  scope: 'public',
});
const websitePackageByIdPublicCache = new TtlReadCache<WebsitePackageRecord | null>({
  defaultTtlMs: 60_000,
  scope: 'public',
});
const websiteMyOrdersPrivateCache = new TtlReadCache<WebsiteOrderRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const websiteAdminPackagesPrivateCache = new TtlReadCache<WebsitePackageRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const websiteAdminOrdersPrivateCache = new TtlReadCache<WebsiteOrderRecord[]>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const websiteAdminOrdersPageCache = new TtlReadCache<
  CursorPageResult<WebsiteOrderRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30_000,
  scope: 'private',
});
const websiteReadCoalescer = new RequestCoalescer();

export function invalidateWebsiteManagementReadCaches(): void {
  websitePackagesPublicCache.clear();
  websitePackageByIdPublicCache.clear();
  websiteMyOrdersPrivateCache.clear();
  websiteAdminPackagesPrivateCache.clear();
  websiteAdminOrdersPrivateCache.clear();
  websiteAdminOrdersPageCache.clear();
}

export enum FirestoreOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: FirestoreOperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function isFirestoreQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const combined = `${code} ${msg}`.toLowerCase();
  const isQuota =
    combined.includes('resource-exhausted') ||
    combined.includes('quota limit exceeded') ||
    combined.includes('quota exceeded') ||
    combined.includes('free daily read units') ||
    combined.includes('http_429');
  if (isQuota) {
    tripQuotaCircuitBreaker(error);
  }
  return isQuota;
}

export function formatWebsiteErrorMessageBn(
  error: unknown,
  fallbackBn: string
): string {
  if (isFirestoreQuotaExceededError(error)) {
    return 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার ডেটা লোড করা যাবে।';
  }
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw.trim()) return fallbackBn;
  if (raw.trim().startsWith('{') && raw.includes('"operationType"')) {
    return fallbackBn;
  }
  return raw;
}

export function handleFirestoreError(
  error: unknown,
  operationType: FirestoreOperationType,
  path: string | null
): never {
  if (isFirestoreQuotaExceededError(error)) {
    throw new Error(
      'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
    );
  }
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let hasTestedWebsiteConnection = false;

export async function testWebsiteDatabaseConnection(): Promise<void> {
  if (hasTestedWebsiteConnection) return;
  hasTestedWebsiteConnection = true;
  try {
    await getDocFromServer(doc(db, 'stgSettings', 'platform_project_availability'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function formatWebsitePriceBdt(amountBdt: number): string {
  const safe = Number.isFinite(amountBdt) ? Math.max(0, Math.round(amountBdt)) : 0;
  return `৳${safe.toLocaleString('en-US')}`;
}

export function normalizeWebsiteMobileInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) return digits.slice(2);
  if (digits.length === 14 && digits.startsWith('008801')) return digits.slice(4);
  return digits;
}

export function isValidWebsiteBdMobile(raw: string): boolean {
  const norm = normalizeWebsiteMobileInput(raw);
  return /^01[3-9]\d{8}$/.test(norm);
}

function toIsoDate(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (
    typeof val === 'object' &&
    typeof (val as { toDate?: () => Date }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (val instanceof Date) return val.toISOString();
  return '';
}

function mapWebsitePackageSnapshot(
  raw: Record<string, any>,
  docId: string
): WebsitePackageRecord | null {
  const packageId = String(raw.packageId || docId || '').trim();
  const name = String(raw.name || '').trim();
  const priceBdt = Number(raw.priceBdt);
  if (!packageId || name.length < 2 || !Number.isFinite(priceBdt) || priceBdt <= 0) {
    return null;
  }

  const features = Array.isArray(raw.features)
    ? raw.features.map((f) => String(f || '').trim()).filter(Boolean)
    : [];
  const previewImages = Array.isArray(raw.previewImages)
    ? raw.previewImages.map((u) => String(u || '').trim()).filter(Boolean)
    : [];
  const thumbnailImage = String(raw.thumbnailImage || previewImages[0] || '').trim();

  return {
    packageId,
    name,
    ...(typeof raw.slug === 'string' && raw.slug.trim() ? { slug: raw.slug.trim() } : {}),
    ...(typeof raw.category === 'string' && raw.category.trim() ? { category: raw.category.trim() } : {}),
    shortDescription: String(raw.shortDescription || '').trim(),
    description: String(raw.description || '').trim(),
    features,
    priceBdt,
    thumbnailImage,
    previewImages: previewImages.length > 0 ? previewImages : thumbnailImage ? [thumbnailImage] : [],
    ...(typeof raw.demoUrl === 'string' && raw.demoUrl.trim() ? { demoUrl: raw.demoUrl.trim() } : {}),
    ...(typeof raw.deliveryEstimateText === 'string' && raw.deliveryEstimateText.trim()
      ? { deliveryEstimateText: raw.deliveryEstimateText.trim() }
      : {}),
    publicationStatus:
      raw.publicationStatus === 'published' ||
      raw.publicationStatus === 'draft' ||
      raw.publicationStatus === 'archived'
        ? raw.publicationStatus
        : 'draft',
    isEnabled: raw.isEnabled === true,
    sortOrder: Number.isFinite(Number(raw.sortOrder)) ? Number(raw.sortOrder) : 0,
    ...(typeof raw.updatedByUid === 'string' && raw.updatedByUid.trim()
      ? { updatedByUid: raw.updatedByUid.trim() }
      : {}),
    ...(typeof raw.updatedByEmail === 'string' && raw.updatedByEmail.trim()
      ? { updatedByEmail: raw.updatedByEmail.trim() }
      : {}),
    createdAt: toIsoDate(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoDate(raw.updatedAt) || new Date(0).toISOString(),
  };
}

function mapWebsiteOrderSnapshot(
  raw: Record<string, any>,
  docId: string
): WebsiteOrderRecord | null {
  const orderId = String(raw.orderId || docId || '').trim();
  const ownerUid = String(raw.ownerUid || '').trim();
  const packageId = String(raw.packageId || '').trim();
  const price = Number(raw.packagePriceBdt);
  if (!orderId || !ownerUid || !packageId || !Number.isFinite(price) || price <= 0) {
    return null;
  }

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
    packagePriceBdt: price,
    ...(typeof raw.notes === 'string' && raw.notes.trim() ? { notes: raw.notes.trim() } : {}),
    status: raw.status || 'Pending',
    idempotencyKey: String(raw.idempotencyKey || '').trim(),
    ...(typeof raw.adminNote === 'string' && raw.adminNote.trim()
      ? { adminNote: raw.adminNote.trim() }
      : {}),
    ...(typeof raw.assignedDeveloperNote === 'string' && raw.assignedDeveloperNote.trim()
      ? { assignedDeveloperNote: raw.assignedDeveloperNote.trim() }
      : {}),
    createdAt: toIsoDate(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoDate(raw.updatedAt) || new Date(0).toISOString(),
  };
}

function sortPackages(items: WebsitePackageRecord[]): WebsitePackageRecord[] {
  return [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

function sortOrdersNewestFirst(items: WebsiteOrderRecord[]): WebsiteOrderRecord[] {
  return [...items].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function fetchPublishedWebsitePackagesFromApi(): Promise<WebsitePackageRecord[]> {
  const idToken = auth.currentUser ? await getValidIdTokenSafe(auth.currentUser) : null;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const res = await fetch('/api/website-packages', {
    method: 'GET',
    headers,
  });
  const payload = (await res.json().catch(() => ({}))) as WebsitePackagesListResponse;
  if (!res.ok || !payload.ok) {
    throw new Error(
      payload.messageBn || 'ডাটাবেস থেকে ওয়েবসাইট প্যাকেজ লোড করা যায়নি।'
    );
  }
  return Array.isArray(payload.packages) ? payload.packages : [];
}

/**
 * Real-time subscription to published & enabled E-commerce Website Packages managed by Admin Panel.
 * Contains ZERO hardcoded packages. If none are published, emits an empty array [].
 */
export function subscribeToPublishedWebsitePackages(
  onData: (packages: WebsitePackageRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return createSharedMulticastSubscription<WebsitePackageRecord[]>({
    key: 'websitePackages:published',
    getInitialValue: () => websitePackagesPublicCache.get('published') ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        const cached = websitePackagesPublicCache.get('published');
        if (cached) {
          emit(cached);
        } else {
          emitError(
            new Error(
              'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
            )
          );
        }
        return () => {};
      }
      let isActive = true;
      const packagesQuery = query(
        collection(db, WEBSITE_PACKAGES_COLLECTION),
        where('publicationStatus', '==', 'published'),
        where('isEnabled', '==', true)
      );

      const unsubscribe = onSnapshot(
        packagesQuery,
        (snapshot) => {
          if (!isActive) return;
          const items: WebsitePackageRecord[] = [];
          snapshot.forEach((docSnap) => {
            const mapped = mapWebsitePackageSnapshot(docSnap.data(), docSnap.id);
            if (mapped && mapped.publicationStatus === 'published' && mapped.isEnabled) {
              items.push(mapped);
            }
          });
          const sorted = sortPackages(items);
          websitePackagesPublicCache.set('published', sorted);
          emit(sorted);
        },
        (error) => {
          if (!isActive) return;
          if (isFirestoreQuotaExceededError(error)) {
            emitError(
              new Error(
                formatWebsiteErrorMessageBn(
                  error,
                  'ডাটাবেসের দৈনিক রিড সীমা শেষ হয়ে গেছে।'
                )
              )
            );
            return;
          }
          websiteReadCoalescer
            .coalesce('api:websitePackages:published', () => fetchPublishedWebsitePackagesFromApi())
            .then((apiItems) => {
              if (!isActive) return;
              const sorted = sortPackages(apiItems);
              websitePackagesPublicCache.set('published', sorted);
              emit(sorted);
            })
            .catch(() => {
              try {
                handleFirestoreError(error, FirestoreOperationType.LIST, WEBSITE_PACKAGES_COLLECTION);
              } catch (structuredErr) {
                if (isActive) {
                  emitError(
                    new Error(
                      formatWebsiteErrorMessageBn(
                        structuredErr,
                        'প্যাকেজ তালিকা লোড করতে সমস্যা হয়েছে।'
                      )
                    )
                  );
                }
              }
            });
        }
      );

      return () => {
        isActive = false;
        unsubscribe();
      };
    },
  });
}

export async function fetchPublishedWebsitePackageById(
  packageId: string
): Promise<WebsitePackageRecord | null> {
  const cleanId = String(packageId || '').trim();
  if (!cleanId) return null;

  const cached = websitePackageByIdPublicCache.get(cleanId);
  if (cached !== undefined) {
    return cached;
  }

  return websiteReadCoalescer.coalesce(`websitePackage:byId:${cleanId}`, async () => {
    if (!isQuotaCircuitOpen()) {
      try {
        const snap = await getDoc(doc(db, WEBSITE_PACKAGES_COLLECTION, cleanId));
        if (snap.exists()) {
          const mapped = mapWebsitePackageSnapshot(snap.data(), snap.id);
          const result =
            mapped && mapped.publicationStatus === 'published' && mapped.isEnabled ? mapped : null;
          websitePackageByIdPublicCache.set(cleanId, result);
          return result;
        }
        websitePackageByIdPublicCache.set(cleanId, null);
        return null;
      } catch (err) {
        if (isFirestoreQuotaExceededError(err)) {
          return null;
        }
        // Fallback to authoritative backend API below
      }
    }

    const res = await fetch(`/api/website-packages/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) {
      websitePackageByIdPublicCache.set(cleanId, null);
      return null;
    }
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      package?: WebsitePackageRecord;
    };
    const result = res.ok && payload.ok && payload.package ? payload.package : null;
    websitePackageByIdPublicCache.set(cleanId, result);
    return result;
  });
}

export async function fetchMyWebsiteOrdersFromApi(): Promise<WebsiteOrderRecord[]> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) {
    throw new Error('আপনার অর্ডার দেখার জন্য অনুগ্রহ করে প্রথমে লগইন করুন।');
  }
  const res = await fetch('/api/website-orders/my', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as MyWebsiteOrdersResponse;
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'আপনার অর্ডার তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.orders) ? payload.orders : [];
}

/**
 * Real-time subscription strictly scoped to the signed-in user's own Website Orders (ownerUid == uid).
 */
export function subscribeToMyWebsiteOrders(
  uid: string,
  onData: (orders: WebsiteOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }

  return createSharedMulticastSubscription<WebsiteOrderRecord[]>({
    key: `websiteOrders:user:${cleanUid}`,
    getInitialValue: () => websiteMyOrdersPrivateCache.get(cleanUid) ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        const cached = websiteMyOrdersPrivateCache.get(cleanUid);
        if (cached) {
          emit(cached);
        } else {
          emitError(
            new Error(
              'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
            )
          );
        }
        return () => {};
      }

      let isActive = true;
      const ordersQuery = query(
        collection(db, WEBSITE_ORDERS_COLLECTION),
        where('ownerUid', '==', cleanUid)
      );

      const unsubscribe = onSnapshot(
        ordersQuery,
        (snapshot) => {
          if (!isActive) return;
          const items: WebsiteOrderRecord[] = [];
          snapshot.forEach((docSnap) => {
            const mapped = mapWebsiteOrderSnapshot(docSnap.data(), docSnap.id);
            if (mapped && mapped.ownerUid === cleanUid) {
              items.push(mapped);
            }
          });
          const sorted = sortOrdersNewestFirst(items);
          websiteMyOrdersPrivateCache.set(cleanUid, sorted);
          emit(sorted);
        },
        (error) => {
          if (!isActive) return;
          if (isFirestoreQuotaExceededError(error)) {
            emitError(
              new Error(
                formatWebsiteErrorMessageBn(
                  error,
                  'ডাটাবেসের দৈনিক রিড সীমা শেষ হয়ে গেছে।'
                )
              )
            );
            return;
          }
          websiteReadCoalescer
            .coalesce(`api:websiteOrders:user:${cleanUid}`, () => fetchMyWebsiteOrdersFromApi())
            .then((apiOrders) => {
              if (!isActive) return;
              const scoped = sortOrdersNewestFirst(
                apiOrders.filter((item) => item.ownerUid === cleanUid)
              );
              websiteMyOrdersPrivateCache.set(cleanUid, scoped);
              emit(scoped);
            })
            .catch(() => {
              try {
                handleFirestoreError(error, FirestoreOperationType.LIST, WEBSITE_ORDERS_COLLECTION);
              } catch (structuredErr) {
                if (isActive) {
                  emitError(
                    new Error(
                      formatWebsiteErrorMessageBn(
                        structuredErr,
                        'অর্ডার স্ট্যাটাস লোড করতে সমস্যা হয়েছে।'
                      )
                    )
                  );
                }
              }
            });
        }
      );

      return () => {
        isActive = false;
        unsubscribe();
      };
    },
  });
}

export function generateWebsiteOrderIdempotencyKey(uid: string, packageId: string): string {
  const uidPart = String(uid || 'guest').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'usr';
  const pkgPart = String(packageId || 'pkg').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'pkg';
  const randPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${uidPart}_${pkgPart}_${randPart}`.slice(0, 90);
}

/**
 * Submits a customer Website Package order exclusively through the backend verification API.
 * Never allows client-side price tampering or non-Pending status creation.
 */
export async function submitWebsitePackageOrder(
  input: WebsiteOrderCreateInput
): Promise<WebsiteOrderCreateResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'অর্ডার কনফার্ম করতে অনুগ্রহ করে প্রথমে আপনার অ্যাকাউন্টে লগইন করুন।',
    };
  }

  const response = await fetch('/api/website-orders/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      customerName: input.customerName.trim(),
      mobileNumber: normalizeWebsiteMobileInput(input.mobileNumber),
      email: input.email?.trim() || '',
      businessName: input.businessName.trim(),
      businessType: input.businessType.trim(),
      websiteDescription: input.websiteDescription?.trim() || '',
      packageId: input.packageId.trim(),
      expectedPriceBdt: input.expectedPriceBdt,
      notes: input.notes?.trim() || '',
      idempotencyKey: input.idempotencyKey.trim(),
    }),
  });

  const data = (await response.json().catch(() => null)) as WebsiteOrderCreateResponse | null;
  if (!data) {
    return {
      ok: false,
      errorCode: 'INVALID_SERVER_RESPONSE',
      messageBn: 'সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।',
    };
  }

  return data;
}

// ============================================================================
// Admin Panel Website Package & Order Management Functions
// ============================================================================

export async function fetchAllWebsitePackagesForAdminFromApi(): Promise<WebsitePackageRecord[]> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) {
    throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');
  }
  const res = await fetch('/api/admin/website-packages', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as WebsitePackagesListResponse;
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'প্যাকেজ তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.packages) ? payload.packages : [];
}

/**
 * Real-time subscription to ALL website packages (published, draft, archived) for Super Admin.
 */
export function subscribeToAllWebsitePackagesForAdmin(
  onData: (packages: WebsitePackageRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return createSharedMulticastSubscription<WebsitePackageRecord[]>({
    key: 'websitePackages:admin',
    getInitialValue: () => websiteAdminPackagesPrivateCache.get('admin') ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        const cached = websiteAdminPackagesPrivateCache.get('admin');
        if (cached) {
          emit(cached);
        } else {
          emitError(
            new Error(
              'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
            )
          );
        }
        return () => {};
      }

      let isActive = true;
      const packagesCollection = collection(db, WEBSITE_PACKAGES_COLLECTION);

      const unsubscribe = onSnapshot(
        packagesCollection,
        (snapshot) => {
          if (!isActive) return;
          const items: WebsitePackageRecord[] = [];
          snapshot.forEach((docSnap) => {
            const mapped = mapWebsitePackageSnapshot(docSnap.data(), docSnap.id);
            if (mapped) {
              items.push(mapped);
            }
          });
          const sorted = sortPackages(items);
          websiteAdminPackagesPrivateCache.set('admin', sorted);
          emit(sorted);
        },
        (error) => {
          if (!isActive) return;
          if (isFirestoreQuotaExceededError(error)) {
            emitError(
              new Error(
                formatWebsiteErrorMessageBn(error, 'ডাটাবেসের দৈনিক রিড সীমা শেষ হয়ে গেছে।')
              )
            );
            return;
          }
          websiteReadCoalescer
            .coalesce('api:websitePackages:admin', () => fetchAllWebsitePackagesForAdminFromApi())
            .then((apiItems) => {
              if (!isActive) return;
              const sorted = sortPackages(apiItems);
              websiteAdminPackagesPrivateCache.set('admin', sorted);
              emit(sorted);
            })
            .catch(() => {
              if (isActive) {
                emitError(
                  new Error(
                    formatWebsiteErrorMessageBn(error, 'অ্যাডমিন প্যাকেজ তালিকা লোড করতে সমস্যা হয়েছে।')
                  )
                );
              }
            });
        }
      );

      return () => {
        isActive = false;
        unsubscribe();
      };
    },
  });
}

/**
 * Creates or updates a Website Package via the authoritative Admin API with client SDK fallback.
 */
export async function adminSaveWebsitePackage(
  input: WebsitePackageSaveInput
): Promise<WebsitePackageSaveResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'প্যাকেজ সংরক্ষণ করতে অনুগ্রহ করে অ্যাডমিন অ্যাকাউন্টে লগইন করুন।',
    };
  }

  try {
    const res = await fetch('/api/admin/website-packages/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await res.json().catch(() => null)) as WebsitePackageSaveResponse | null;
    if (payload && payload.ok && payload.package) {
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback to direct Firestore SDK write below (enforced by firestore.rules isAdmin())
  }

  try {
    const packageId =
      input.packageId && input.packageId.trim()
        ? input.packageId.trim()
        : `WEBPKG-${Date.now().toString(36).toUpperCase()}-${Math.random()
            .toString(36)
            .slice(2, 6)
            .toUpperCase()}`;
    const pkgRef = doc(db, WEBSITE_PACKAGES_COLLECTION, packageId);
    let existingCreatedAt = '';
    try {
      const existingSnap = await getDoc(pkgRef);
      if (existingSnap.exists()) {
        existingCreatedAt = toIsoDate(existingSnap.data()?.createdAt);
      }
    } catch {
      // Ignore read error before set
    }
    const nowIso = new Date().toISOString();
    const cleanFeatures = (input.features || [])
      .map((f) => String(f || '').trim())
      .filter(Boolean)
      .slice(0, 30);
    const cleanPreviews = (input.previewImages || [])
      .map((u) => String(u || '').trim())
      .filter(Boolean)
      .slice(0, 10);
    const thumb = String(input.thumbnailImage || cleanPreviews[0] || '').trim();

    const pkgDoc: WebsitePackageRecord = {
      packageId,
      name: input.name.trim(),
      ...(input.slug?.trim() ? { slug: input.slug.trim() } : {}),
      ...(input.category?.trim() ? { category: input.category.trim() } : {}),
      shortDescription: input.shortDescription.trim(),
      description: (input.description || input.shortDescription).trim(),
      features: cleanFeatures,
      priceBdt: Math.round(Number(input.priceBdt) * 100) / 100,
      thumbnailImage: thumb,
      previewImages: cleanPreviews.length > 0 ? cleanPreviews : thumb ? [thumb] : [],
      ...(input.demoUrl?.trim() ? { demoUrl: input.demoUrl.trim() } : {}),
      ...(input.deliveryEstimateText?.trim()
        ? { deliveryEstimateText: input.deliveryEstimateText.trim() }
        : {}),
      publicationStatus: input.publicationStatus,
      isEnabled: Boolean(input.isEnabled),
      sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
      updatedByUid: user.uid,
      ...(user.email ? { updatedByEmail: user.email } : {}),
      createdAt: existingCreatedAt || nowIso,
      updatedAt: nowIso,
    };

    await setDoc(pkgRef, pkgDoc);
    return {
      ok: true,
      messageBn: `প্যাকেজ "${pkgDoc.name}" সফলভাবে সংরক্ষিত হয়েছে।`,
      package: pkgDoc,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'SAVE_FAILED',
      messageBn: formatWebsiteErrorMessageBn(
        err,
        'ওয়েবসাইট প্যাকেজ ডাটাবেসে সংরক্ষণ করা যায়নি।'
      ),
    };
  }
}

/**
 * Safely deletes a Website Package from `websitePackages/{packageId}` while keeping existing orders intact.
 */
export async function adminDeleteWebsitePackage(
  packageId: string
): Promise<WebsitePackageDeleteResponse> {
  const cleanId = String(packageId || '').trim();
  if (!cleanId) {
    return {
      ok: false,
      errorCode: 'INVALID_PACKAGE_ID',
      messageBn: 'প্যাকেজ আইডি সঠিক নয়।',
    };
  }

  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'প্যাকেজ ডিলিট করতে অ্যাডমিন লগইন প্রয়োজন।',
    };
  }

  try {
    const res = await fetch('/api/admin/website-packages/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ packageId: cleanId }),
    });
    const payload = (await res.json().catch(() => null)) as WebsitePackageDeleteResponse | null;
    if (payload && payload.ok) {
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback to client SDK deleteDoc below
  }

  try {
    await deleteDoc(doc(db, WEBSITE_PACKAGES_COLLECTION, cleanId));
    return {
      ok: true,
      deletedPackageId: cleanId,
      messageBn: 'প্যাকেজটি সফলভাবে মুছে ফেলা হয়েছে (বিদ্যমান অর্ডার হিস্ট্রি অক্ষত রয়েছে)।',
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'DELETE_FAILED',
      messageBn: formatWebsiteErrorMessageBn(err, 'প্যাকেজটি মুছে ফেলা যায়নি।'),
    };
  }
}

export async function fetchAllWebsiteOrdersForAdminFromApi(): Promise<WebsiteOrderRecord[]> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) {
    throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');
  }
  const res = await fetch('/api/admin/website-orders', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as MyWebsiteOrdersResponse;
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'ওয়েবসাইট অর্ডার তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.orders) ? payload.orders : [];
}

/**
 * Real-time subscription to ALL customer Website Orders for Super Admin.
 */
export function subscribeToAllWebsiteOrdersForAdmin(
  onData: (orders: WebsiteOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return createSharedMulticastSubscription<WebsiteOrderRecord[]>({
    key: 'websiteOrders:admin',
    getInitialValue: () => websiteAdminOrdersPrivateCache.get('admin') ?? undefined,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        const cached = websiteAdminOrdersPrivateCache.get('admin');
        if (cached) {
          emit(cached);
        } else {
          emitError(
            new Error(
              'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা (Daily Read Quota) শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
            )
          );
        }
        return () => {};
      }

      let isActive = true;
      const ordersCollection = collection(db, WEBSITE_ORDERS_COLLECTION);

      const unsubscribe = onSnapshot(
        ordersCollection,
        (snapshot) => {
          if (!isActive) return;
          const items: WebsiteOrderRecord[] = [];
          snapshot.forEach((docSnap) => {
            const mapped = mapWebsiteOrderSnapshot(docSnap.data(), docSnap.id);
            if (mapped) {
              items.push(mapped);
            }
          });
          const sorted = sortOrdersNewestFirst(items);
          websiteAdminOrdersPrivateCache.set('admin', sorted);
          emit(sorted);
        },
        (error) => {
          if (!isActive) return;
          if (isFirestoreQuotaExceededError(error)) {
            emitError(
              new Error(
                formatWebsiteErrorMessageBn(error, 'ডাটাবেসের দৈনিক রিড সীমা শেষ হয়ে গেছে।')
              )
            );
            return;
          }
          websiteReadCoalescer
            .coalesce('api:websiteOrders:admin', () => fetchAllWebsiteOrdersForAdminFromApi())
            .then((apiOrders) => {
              if (!isActive) return;
              const sorted = sortOrdersNewestFirst(apiOrders);
              websiteAdminOrdersPrivateCache.set('admin', sorted);
              emit(sorted);
            })
            .catch(() => {
              if (isActive) {
                emitError(
                  new Error(
                    formatWebsiteErrorMessageBn(error, 'অর্ডার তালিকা লোড করতে সমস্যা হয়েছে।')
                  )
                );
              }
            });
        }
      );

      return () => {
        isActive = false;
        unsubscribe();
      };
    },
  });
}

/**
 * Safe cursor-paginated Admin Website Orders loader (0 data loss, uses automatic single-field createdAt index).
 */
export async function fetchWebsiteOrdersPageForAdmin(params?: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
}): Promise<CursorPageResult<WebsiteOrderRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params?.pageSize, 50, 10, 100);
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: false,
    };
  }
  const cursorDoc = params?.cursorDoc ?? null;
  const cacheKey = `admin:websiteOrders:page:${safePageSize}:${cursorDoc?.id || 'first'}`;

  if (params?.forceRefresh) {
    websiteAdminOrdersPageCache.invalidatePrefix('admin:websiteOrders:page:');
  } else {
    const cached = websiteAdminOrdersPageCache.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }
  }

  if (isQuotaCircuitOpen()) {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      pageSize: safePageSize,
      fromCache: false,
      quotaBlocked: true,
    };
  }

  return websiteReadCoalescer.coalesce(cacheKey, async () => {
    const q = cursorDoc
      ? query(
          collection(db, WEBSITE_ORDERS_COLLECTION),
          orderBy('createdAt', 'desc'),
          startAfter(cursorDoc),
          limit(safePageSize + 1)
        )
      : query(
          collection(db, WEBSITE_ORDERS_COLLECTION),
          orderBy('createdAt', 'desc'),
          limit(safePageSize + 1)
        );
    try {
      const snap = await getDocs(q);
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snap.docs, safePageSize);
      const items = pageDocs
        .map((docSnap) => mapWebsiteOrderSnapshot(docSnap.data(), docSnap.id))
        .filter((x): x is WebsiteOrderRecord => x !== null);
      const result: CursorPageResult<WebsiteOrderRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        nextCursor,
        hasMore,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      websiteAdminOrdersPageCache.set(cacheKey, result);
      return result;
    } catch (error) {
      if (isFirestoreQuotaExceededError(error)) {
        return {
          items: [],
          nextCursor: null,
          hasMore: false,
          pageSize: safePageSize,
          fromCache: false,
          quotaBlocked: true,
        };
      }
      throw error;
    }
  });
}

/**
 * Updates Website Order status and admin/developer notes via authoritative Admin API.
 */
export async function adminUpdateWebsiteOrderStatus(
  input: WebsiteOrderStatusUpdateInput
): Promise<WebsiteOrderStatusUpdateResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'অর্ডারের স্ট্যাটাস পরিবর্তন করতে অ্যাডমিন লগইন প্রয়োজন।',
    };
  }

  try {
    const res = await fetch('/api/admin/website-orders/update-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await res.json().catch(() => null)) as WebsiteOrderStatusUpdateResponse | null;
    if (payload && payload.ok && payload.order) {
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback to client SDK update below
  }

  try {
    const orderRef = doc(db, WEBSITE_ORDERS_COLLECTION, input.orderId.trim());
    const snap = await getDoc(orderRef);
    if (!snap.exists()) {
      return {
        ok: false,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'অর্ডারটি ডাটাবেসে পাওয়া যায়নি।',
      };
    }
    const existing = mapWebsiteOrderSnapshot(snap.data(), snap.id);
    if (!existing) {
      return {
        ok: false,
        errorCode: 'INVALID_ORDER_DATA',
        messageBn: 'অর্ডারের তথ্য সঠিক ফরম্যাটে নেই।',
      };
    }

    const adminNote =
      input.adminNote !== undefined
        ? input.adminNote.trim().slice(0, 1000)
        : existing.adminNote || '';
    const assignedDeveloperNote =
      input.assignedDeveloperNote !== undefined
        ? input.assignedDeveloperNote.trim().slice(0, 1000)
        : existing.assignedDeveloperNote || '';

    const updatedOrder: WebsiteOrderRecord = {
      orderId: existing.orderId,
      ownerUid: existing.ownerUid,
      ownerEmail: existing.ownerEmail,
      customerName: existing.customerName,
      mobileNumber: existing.mobileNumber,
      ...(existing.email ? { email: existing.email } : {}),
      businessName: existing.businessName,
      businessType: existing.businessType,
      packageId: existing.packageId,
      packageNameSnapshot: existing.packageNameSnapshot,
      packagePriceBdt: existing.packagePriceBdt,
      ...(existing.notes ? { notes: existing.notes } : {}),
      status: input.status,
      idempotencyKey: existing.idempotencyKey,
      ...(adminNote ? { adminNote } : {}),
      ...(assignedDeveloperNote ? { assignedDeveloperNote } : {}),
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    await setDoc(orderRef, updatedOrder);
    return {
      ok: true,
      messageBn: `অর্ডার (${updatedOrder.orderId})-এর স্ট্যাটাস "${input.status}"-এ আপডেট করা হয়েছে।`,
      order: updatedOrder,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'ORDER_UPDATE_FAILED',
      messageBn: formatWebsiteErrorMessageBn(
        err,
        'অর্ডারের স্ট্যাটাস আপডেট করা যায়নি।'
      ),
    };
  }
}

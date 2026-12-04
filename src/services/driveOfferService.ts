import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import {
  auth,
  db,
  getValidIdTokenSafe,
  isQuotaCircuitOpen,
  tripQuotaCircuitBreaker,
} from './firebaseClient';
import {
  CANONICAL_DRIVE_OPERATORS,
  type DriveAdminOffersPageParams,
  type DriveAdminOrdersPageParams,
  type DriveManagementSummary,
  type DriveManagementSummaryResponse,
  type DriveOfferCatalogResponse,
  type DriveOfferRecord,
  type DriveOfferSaveInput,
  type DriveOfferSaveResponse,
  type DriveOperatorRecord,
  type DriveOperatorSaveInput,
  type DriveOperatorSaveResponse,
  type DriveOrderCreateInput,
  type DriveOrderCreateResponse,
  type DriveOrderListResponse,
  type DriveOrderRecord,
  type DriveOrderStatusUpdateInput,
  type DriveOrderStatusUpdateResponse,
  type DrivePaginatedPage,
} from '../types/driveOffer';
import {
  InFlightRequestCoalescer,
  TtlMemoryCache,
  clampDrivePageSize,
  decodeDriveCursor,
  encodeDriveCursor,
} from '../utils/driveReadCache';

export const DRIVE_OPERATORS_COLLECTION = 'driveOperators';
export const DRIVE_OFFERS_COLLECTION = 'driveOffers';
export const DRIVE_ORDERS_COLLECTION = 'driveOrders';

const DRIVE_LOCAL_SYNC_EVENT = 'alfatiha-drive-offer-sync';

const QUOTA_EXHAUSTED_MESSAGE_BN =
  'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।';

// Strictly in-memory TTL cache (never persisted to localStorage/sessionStorage)
const driveClientCache = new TtlMemoryCache<any>({
  defaultTtlMs: 60_000,
  maxEntries: 120,
});
const driveClientCoalescer = new InFlightRequestCoalescer();
let lastCachedOrdersUid = '';

export function clearDriveOfferClientCache(): void {
  driveClientCache.clear();
  driveClientCoalescer.clear();
  lastCachedOrdersUid = '';
}

export function clearPrivateDriveOrderCache(): void {
  driveClientCache.invalidateByPrefix('my_orders:');
  driveClientCache.invalidateByPrefix('admin:');
  lastCachedOrdersUid = '';
}

export function invalidateAdminDriveCaches(scopes: {
  operators?: boolean;
  offers?: boolean;
  orders?: boolean;
}): void {
  if (scopes.operators) {
    driveClientCache.invalidateByPrefix('catalog:');
    driveClientCache.invalidateByPrefix('admin:operators:');
    driveClientCache.invalidateByPrefix('admin:summary');
  }
  if (scopes.offers) {
    driveClientCache.invalidateByPrefix('catalog:');
    driveClientCache.invalidateByPrefix('admin:offers:');
    driveClientCache.invalidateByPrefix('admin:summary');
  }
  if (scopes.orders) {
    driveClientCache.invalidateByPrefix('my_orders:');
    driveClientCache.invalidateByPrefix('admin:orders:');
    driveClientCache.invalidateByPrefix('admin:summary');
  }
}

export function getDriveClientCacheDiagnostics(): {
  cacheEntries: number;
  inFlightRequests: number;
} {
  return {
    cacheEntries: driveClientCache.size(),
    inFlightRequests: driveClientCoalescer.activeCount(),
  };
}

export function isDriveQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const combined = `${code} ${msg}`.toLowerCase();
  const isQuota =
    combined.includes('resource-exhausted') ||
    combined.includes('resource_exhausted') ||
    combined.includes('quota limit exceeded') ||
    combined.includes('quota exceeded') ||
    combined.includes('free daily read units') ||
    combined.includes('দৈনিক রিড সীমা শেষ') ||
    combined.includes('http_429') ||
    combined.includes('429');
  if (isQuota) {
    tripQuotaCircuitBreaker(error);
  }
  return isQuota;
}

export function formatDriveErrorMessageBn(
  error: unknown,
  fallbackBn: string
): string {
  if (isDriveQuotaExceededError(error)) {
    return 'Firestore ফ্রি-টিয়ারের দৈনিক রিড সীমা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।';
  }
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw.trim()) return fallbackBn;
  return raw;
}

export function normalizeDriveMobileInput(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) return digits.slice(2);
  if (digits.length === 14 && digits.startsWith('008801')) return digits.slice(4);
  return digits;
}

export function isValidDriveBdMobileInput(raw: string): boolean {
  const norm = normalizeDriveMobileInput(raw);
  return /^01[3-9]\d{8}$/.test(norm);
}

export function formatDrivePriceBdt(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `৳ ${safe.toLocaleString('en-US')}`;
}

export function getPresetCanonicalOperators(): DriveOperatorRecord[] {
  const nowIso = new Date(0).toISOString();
  return CANONICAL_DRIVE_OPERATORS.map((item) => ({
    ...item,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));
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

function mapOperatorSnapshot(
  raw: Record<string, any>,
  docId: string
): DriveOperatorRecord | null {
  const operatorId = String(raw.operatorId || docId || '').trim();
  const name = String(raw.name || '').trim();
  if (!operatorId || name.length < 2) return null;
  return {
    operatorId,
    name,
    nameBn: String(raw.nameBn || name).trim(),
    shortCode: String(raw.shortCode || name.slice(0, 6))
      .trim()
      .toUpperCase(),
    slug: String(raw.slug || operatorId).trim().toLowerCase(),
    logoUrl: String(raw.logoUrl || '').trim(),
    brandColor: /^#[0-9a-fA-F]{6}$/.test(String(raw.brandColor || '').trim())
      ? String(raw.brandColor).trim()
      : '#EA580C',
    isActive: raw.isActive === true,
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

function mapOfferSnapshot(
  raw: Record<string, any>,
  docId: string
): DriveOfferRecord | null {
  const offerId = String(raw.offerId || docId || '').trim();
  const operatorId = String(raw.operatorId || '').trim();
  const offerName = String(raw.offerName || '').trim();
  const price = Number(raw.sellingPriceBdt);
  if (
    !offerId ||
    !operatorId ||
    offerName.length < 2 ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null;
  }
  return {
    offerId,
    operatorId,
    operatorNameSnapshot: String(raw.operatorNameSnapshot || operatorId).trim(),
    operatorLogoSnapshot: String(raw.operatorLogoSnapshot || '').trim(),
    category:
      raw.category === 'bundle' ||
      raw.category === 'internet' ||
      raw.category === 'minute'
        ? raw.category
        : 'bundle',
    offerName,
    internetAmount: String(raw.internetAmount || '').trim(),
    minuteAmount: String(raw.minuteAmount || '').trim(),
    smsAmount: String(raw.smsAmount || '').trim(),
    validity: String(raw.validity || '').trim(),
    cashbackText: String(raw.cashbackText || '').trim(),
    packageCode: String(raw.packageCode || '').trim(),
    sellingPriceBdt: Math.round(price * 100) / 100,
    simType:
      raw.simType === 'prepaid' ||
      raw.simType === 'postpaid' ||
      raw.simType === 'both'
        ? raw.simType
        : 'prepaid',
    description: String(raw.description || '').trim(),
    isActive: raw.isActive === true,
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

function mapOrderSnapshot(
  raw: Record<string, any>,
  docId: string
): DriveOrderRecord | null {
  const orderId = String(raw.orderId || docId || '').trim();
  const ownerUid = String(raw.ownerUid || '').trim();
  const offerId = String(raw.offerId || '').trim();
  const price = Number(raw.orderAmountBdt);
  if (
    !orderId ||
    !ownerUid ||
    !offerId ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null;
  }

  return {
    orderId,
    ownerUid,
    ownerName: String(raw.ownerName || 'রিসেলার').trim(),
    ownerEmail: String(raw.ownerEmail || '').trim(),
    customerMobile: String(raw.customerMobile || '').trim(),
    operatorId: String(raw.operatorId || '').trim(),
    operatorNameSnapshot: String(raw.operatorNameSnapshot || '').trim(),
    operatorLogoSnapshot: String(raw.operatorLogoSnapshot || '').trim(),
    offerId,
    offerNameSnapshot: String(raw.offerNameSnapshot || '').trim(),
    categorySnapshot:
      raw.categorySnapshot === 'internet' || raw.categorySnapshot === 'minute'
        ? raw.categorySnapshot
        : 'bundle',
    internetAmountSnapshot: String(raw.internetAmountSnapshot || '').trim(),
    minuteAmountSnapshot: String(raw.minuteAmountSnapshot || '').trim(),
    smsAmountSnapshot: String(raw.smsAmountSnapshot || '').trim(),
    validitySnapshot: String(raw.validitySnapshot || '').trim(),
    cashbackSnapshot: String(raw.cashbackSnapshot || '').trim(),
    packageCodeSnapshot: String(raw.packageCodeSnapshot || '').trim(),
    descriptionSnapshot: String(raw.descriptionSnapshot || '').trim(),
    simType: raw.simType === 'postpaid' ? 'postpaid' : 'prepaid',
    orderAmountBdt: Math.round(price * 100) / 100,
    paymentMethod: raw.paymentMethod || 'platform_wallet_request',
    paymentMethodLabelBn: String(raw.paymentMethodLabelBn || '').trim(),
    paymentStatus: raw.paymentStatus || 'Pending',
    paymentInfoSnapshot: String(raw.paymentInfoSnapshot || '').trim(),
    status: raw.status || 'Pending',
    statusHistory: Array.isArray(raw.statusHistory) ? raw.statusHistory : [],
    adminNote: String(raw.adminNote || '').trim(),
    idempotencyKey: String(raw.idempotencyKey || '').trim(),
    createdAt: toIsoDate(raw.createdAt) || new Date(0).toISOString(),
    updatedAt: toIsoDate(raw.updatedAt) || new Date(0).toISOString(),
  };
}

function sortOperators(items: DriveOperatorRecord[]): DriveOperatorRecord[] {
  return [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name);
  });
}

function sortOffers(items: DriveOfferRecord[]): DriveOfferRecord[] {
  return [...items].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

function sortOrdersNewestFirst(items: DriveOrderRecord[]): DriveOrderRecord[] {
  return [...items].sort((a, b) =>
    String(b.createdAt).localeCompare(String(a.createdAt))
  );
}

export function generateDriveOrderIdempotencyKey(
  uid: string,
  offerId: string
): string {
  const uidPart =
    String(uid || 'guest')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 12) || 'usr';
  const offPart =
    String(offerId || 'off')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 12) || 'off';
  const randPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${uidPart}_${offPart}_${randPart}`.slice(0, 90);
}

export function triggerDriveSyncRefresh(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DRIVE_LOCAL_SYNC_EVENT));
  }
}

export async function fetchDriveCatalogFromApi(options?: {
  forceRefresh?: boolean;
}): Promise<DriveOfferCatalogResponse> {
  const idToken = auth.currentUser
    ? await getValidIdTokenSafe(auth.currentUser)
    : null;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  const url = options?.forceRefresh
    ? '/api/drive-offer/catalog?refresh=1'
    : '/api/drive-offer/catalog';
  const res = await fetch(url, {
    method: 'GET',
    headers,
  });
  const payload = (await res.json().catch(() => ({}))) as DriveOfferCatalogResponse;
  if (res.status === 429 || isDriveQuotaExceededError(payload.errorCode || payload.messageBn)) {
    tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(
      payload.messageBn || 'ড্রাইভ অফার ক্যাটালগ লোড করা যায়নি।'
    );
  }
  return payload;
}

/**
 * Quota-optimized public catalog loader:
 * - In-memory 3-minute TTL cache (0 Firestore reads on repeat visits / tab switches)
 * - Coalesces concurrent requests into a single network call
 * - NEVER attaches permanent onSnapshot listeners
 * - Bounded getDocs SDK fallback ONLY if backend API is unreachable on network error
 */
export async function fetchDriveCatalogCached(options?: {
  forceRefresh?: boolean;
}): Promise<DriveOfferCatalogResponse & { fromCache?: boolean; fetchedAt?: string }> {
  const cacheKey = 'catalog:public';
  if (!options?.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...(cached.value as DriveOfferCatalogResponse),
        fromCache: true,
        fetchedAt: cached.fetchedAt,
      };
    }
  }

  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    try {
      const catalog = await fetchDriveCatalogFromApi({
        forceRefresh: options?.forceRefresh,
      });
      const meta = driveClientCache.set(cacheKey, catalog, 180_000);
      return { ...catalog, fromCache: false, fetchedAt: meta.fetchedAt };
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      // Single bounded SDK fallback only if API route is unreachable
      try {
        const [opsSnap, offersSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, DRIVE_OPERATORS_COLLECTION),
              where('isActive', '==', true),
              limit(30)
            )
          ),
          getDocs(
            query(
              collection(db, DRIVE_OFFERS_COLLECTION),
              where('isActive', '==', true),
              limit(120)
            )
          ),
        ]);
        const operators: DriveOperatorRecord[] = [];
        opsSnap.forEach((docSnap) => {
          const mapped = mapOperatorSnapshot(docSnap.data(), docSnap.id);
          if (mapped && mapped.isActive) operators.push(mapped);
        });
        const activeOpSet = new Set(operators.map((op) => op.operatorId));
        const offers: DriveOfferRecord[] = [];
        offersSnap.forEach((docSnap) => {
          const mapped = mapOfferSnapshot(docSnap.data(), docSnap.id);
          if (
            mapped &&
            mapped.isActive &&
            (operators.length === 0 || activeOpSet.has(mapped.operatorId))
          ) {
            offers.push(mapped);
          }
        });
        const catalog: DriveOfferCatalogResponse = {
          ok: true,
          operators: sortOperators(operators),
          offers: sortOffers(offers),
        };
        const meta = driveClientCache.set(cacheKey, catalog, 180_000);
        return { ...catalog, fromCache: false, fetchedAt: meta.fetchedAt };
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('ড্রাইভ অফার ক্যাটালগ লোড করা যায়নি।');
      }
    }
  });
}

export function subscribeToActiveDriveOperators(
  onData: (operators: DriveOperatorRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isQuotaCircuitOpen()) {
    onData(getPresetCanonicalOperators());
    return () => {};
  }

  let isActive = true;
  const q = query(
    collection(db, DRIVE_OPERATORS_COLLECTION),
    where('isActive', '==', true)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!isActive) return;
      const list: DriveOperatorRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOperatorSnapshot(docSnap.data(), docSnap.id);
        if (mapped && mapped.isActive) list.push(mapped);
      });
      onData(sortOperators(list));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(
          new Error(
            formatDriveErrorMessageBn(err, 'ডাটাবেস রিড সীমা শেষ হয়েছে।')
          )
        );
        return;
      }
      fetchDriveCatalogFromApi()
        .then((catalog) => {
          if (isActive) onData(catalog.operators || []);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(
                  err,
                  'অপারেটর তালিকা লোড করা যায়নি।'
                )
              )
            );
          }
        });
    }
  );

  return () => {
    isActive = false;
    unsub();
  };
}

export function subscribeToActiveDriveOffers(
  onData: (offers: DriveOfferRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isQuotaCircuitOpen()) {
    onData([]);
    return () => {};
  }

  let isActive = true;
  const q = query(
    collection(db, DRIVE_OFFERS_COLLECTION),
    where('isActive', '==', true)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!isActive) return;
      const list: DriveOfferRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOfferSnapshot(docSnap.data(), docSnap.id);
        if (mapped && mapped.isActive) list.push(mapped);
      });
      onData(sortOffers(list));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(
          new Error(
            formatDriveErrorMessageBn(err, 'ডাটাবেস রিড সীমা শেষ হয়েছে।')
          )
        );
        return;
      }
      fetchDriveCatalogFromApi()
        .then((catalog) => {
          if (isActive) onData(catalog.offers || []);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(
                  err,
                  'ড্রাইভ অফার তালিকা লোড করা যায়নি।'
                )
              )
            );
          }
        });
    }
  );

  return () => {
    isActive = false;
    unsub();
  };
}

export async function fetchMyDriveOrdersFromApi(options?: {
  forceRefresh?: boolean;
}): Promise<DriveOrderRecord[]> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) {
    throw new Error('আপনার ড্রাইভ অর্ডার দেখতে অনুগ্রহ করে লগইন করুন।');
  }
  const url = options?.forceRefresh
    ? '/api/drive-offer/orders/my?refresh=1'
    : '/api/drive-offer/orders/my';
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as DriveOrderListResponse;
  if (res.status === 429 || isDriveQuotaExceededError(payload.errorCode || payload.messageBn)) {
    tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(
      payload.messageBn || 'আপনার ড্রাইভ অর্ডার তালিকা লোড করা যায়নি।'
    );
  }
  return Array.isArray(payload.orders) ? payload.orders : [];
}

/**
 * Quota-optimized per-user Drive Orders loader:
 * - Strictly keyed by UID in memory (auto-clears on UID change / sign-out)
 * - 60s TTL cache + in-flight request coalescing
 * - Bounded limit(50) SDK fallback ONLY if API unreachable
 */
export async function fetchMyDriveOrdersCached(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<DriveOrderRecord[]> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) return [];

  if (lastCachedOrdersUid && lastCachedOrdersUid !== cleanUid) {
    clearPrivateDriveOrderCache();
  }
  lastCachedOrdersUid = cleanUid;

  const cacheKey = `my_orders:${cleanUid}`;
  if (!options?.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && Array.isArray(cached.value)) {
      return cached.value as DriveOrderRecord[];
    }
  }

  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    try {
      const orders = await fetchMyDriveOrdersFromApi({
        forceRefresh: options?.forceRefresh,
      });
      const scoped = orders.filter((o) => o.ownerUid === cleanUid);
      driveClientCache.set(cacheKey, scoped, 60_000);
      return scoped;
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      // Bounded fallback only if backend unreachable
      try {
        const snap = await getDocs(
          query(
            collection(db, DRIVE_ORDERS_COLLECTION),
            where('ownerUid', '==', cleanUid),
            limit(50)
          )
        );
        const items: DriveOrderRecord[] = [];
        snap.forEach((docSnap) => {
          const mapped = mapOrderSnapshot(docSnap.data(), docSnap.id);
          if (mapped && mapped.ownerUid === cleanUid) items.push(mapped);
        });
        const sorted = sortOrdersNewestFirst(items);
        driveClientCache.set(cacheKey, sorted, 60_000);
        return sorted;
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('আপনার ড্রাইভ অর্ডার তালিকা লোড করা যায়নি।');
      }
    }
  });
}

export function subscribeToMyDriveOrders(
  uid: string,
  onData: (orders: DriveOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    onData([]);
    return () => {};
  }
  if (isQuotaCircuitOpen()) {
    onError?.(new Error('ডাটাবেস রিড সীমা শেষ হয়েছে।'));
    return () => {};
  }

  let isActive = true;
  const q = query(
    collection(db, DRIVE_ORDERS_COLLECTION),
    where('ownerUid', '==', cleanUid)
  );

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!isActive) return;
      const items: DriveOrderRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOrderSnapshot(docSnap.data(), docSnap.id);
        if (mapped && mapped.ownerUid === cleanUid) items.push(mapped);
      });
      onData(sortOrdersNewestFirst(items));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(
          new Error(formatDriveErrorMessageBn(err, 'রিড সীমা শেষ হয়েছে।'))
        );
        return;
      }
      fetchMyDriveOrdersFromApi()
        .then((orders) => {
          if (isActive) onData(orders);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(
                  err,
                  'আপনার ড্রাইভ অর্ডার লোড করা যায়নি।'
                )
              )
            );
          }
        });
    }
  );

  return () => {
    isActive = false;
    unsub();
  };
}

export async function submitDriveOfferOrder(
  input: DriveOrderCreateInput
): Promise<DriveOrderCreateResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn:
        'ড্রাইভ অফার অর্ডার করতে অনুগ্রহ করে প্রথমে আপনার অ্যাকাউন্টে লগইন করুন।',
    };
  }

  const response = await fetch('/api/drive-offer/orders/create', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      offerId: input.offerId.trim(),
      customerMobile: normalizeDriveMobileInput(input.customerMobile),
      simType: input.simType,
      paymentMethod: input.paymentMethod,
      paymentSenderMobile: input.paymentSenderMobile
        ? normalizeDriveMobileInput(input.paymentSenderMobile)
        : '',
      paymentTransactionId: input.paymentTransactionId?.trim() || '',
      customerNote: input.customerNote?.trim() || '',
      idempotencyKey: input.idempotencyKey.trim(),
    }),
  });

  const data = (await response
    .json()
    .catch(() => null)) as DriveOrderCreateResponse | null;
  if (!data) {
    return {
      ok: false,
      errorCode: 'INVALID_SERVER_RESPONSE',
      messageBn: 'সার্ভার থেকে সঠিক উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।',
    };
  }
  if (data.ok) {
    invalidateAdminDriveCaches({ orders: true });
    triggerDriveSyncRefresh();
  }
  return data;
}

// ============================================================================
// Admin API & Subscriptions
// ============================================================================

export async function fetchAllDriveOperatorsForAdminFromApi(options?: {
  forceRefresh?: boolean;
}): Promise<DriveOperatorRecord[]> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');
  const url = options?.forceRefresh
    ? '/api/admin/drive-offer/operators?refresh=1'
    : '/api/admin/drive-offer/operators';
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    operators?: DriveOperatorRecord[];
    errorCode?: string;
    messageBn?: string;
  };
  if (res.status === 429 || isDriveQuotaExceededError(payload.errorCode || payload.messageBn)) {
    tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'অপারেটর তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.operators) ? payload.operators : [];
}

export async function fetchAdminDriveOperatorsCached(options?: {
  forceRefresh?: boolean;
}): Promise<DriveOperatorRecord[]> {
  const cacheKey = 'admin:operators:all';
  if (!options?.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && Array.isArray(cached.value)) {
      return cached.value as DriveOperatorRecord[];
    }
  }
  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    try {
      const operators = await fetchAllDriveOperatorsForAdminFromApi({
        forceRefresh: options?.forceRefresh,
      });
      driveClientCache.set(cacheKey, operators, 180_000);
      return operators;
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      try {
        const snap = await getDocs(
          query(collection(db, DRIVE_OPERATORS_COLLECTION), limit(50))
        );
        const list: DriveOperatorRecord[] = [];
        snap.forEach((docSnap) => {
          const mapped = mapOperatorSnapshot(docSnap.data(), docSnap.id);
          if (mapped) list.push(mapped);
        });
        const sorted = sortOperators(list);
        driveClientCache.set(cacheKey, sorted, 180_000);
        return sorted;
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('অপারেটর তালিকা লোড করা যায়নি।');
      }
    }
  });
}

/**
 * Quota-optimized Admin KPI Summary via Firestore native count() aggregations:
 * - Costs only 7 lightweight aggregation reads instead of scanning full collections
 * - Cached 60s in memory + coalesced
 * - Fallback uses Firestore Web SDK getCountFromServer() (still aggregation-only!)
 */
export async function fetchAdminDriveSummaryCached(options?: {
  forceRefresh?: boolean;
}): Promise<DriveManagementSummary> {
  const cacheKey = 'admin:summary:kpi';
  if (!options?.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return cached.value as DriveManagementSummary;
    }
  }
  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = options?.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    const idToken = await getValidIdTokenSafe(auth.currentUser);
    if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');

    try {
      const url = options?.forceRefresh
        ? '/api/admin/drive-offer/summary?refresh=1'
        : '/api/admin/drive-offer/summary';
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = (await res
        .json()
        .catch(() => ({}))) as DriveManagementSummaryResponse;
      if (
        res.status === 429 ||
        isDriveQuotaExceededError(payload.errorCode || payload.messageBn)
      ) {
        tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(payload.messageBn || 'অ্যাডমিন অনুমোদন প্রয়োজন।');
      }
      if (!res.ok || !payload.ok || !payload.summary) {
        throw new Error(payload.messageBn || 'ড্রাইভ সারাংশ লোড করা যায়নি।');
      }
      driveClientCache.set(cacheKey, payload.summary, 60_000);
      return payload.summary;
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      // Fallback to Firestore Web SDK native count() aggregation queries
      try {
        const offersCol = collection(db, DRIVE_OFFERS_COLLECTION);
        const ordersCol = collection(db, DRIVE_ORDERS_COLLECTION);
        const [
          totalOffersSnap,
          activeOffersSnap,
          totalOrdersSnap,
          pendingSnap,
          processingSnap,
          completedSnap,
          failedSnap,
        ] = await Promise.all([
          getCountFromServer(offersCol),
          getCountFromServer(query(offersCol, where('isActive', '==', true))),
          getCountFromServer(ordersCol),
          getCountFromServer(query(ordersCol, where('status', '==', 'Pending'))),
          getCountFromServer(query(ordersCol, where('status', '==', 'Processing'))),
          getCountFromServer(query(ordersCol, where('status', '==', 'Completed'))),
          getCountFromServer(query(ordersCol, where('status', '==', 'Failed'))),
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
          totalOrders -
            pendingOrders -
            processingOrders -
            completedOrders -
            failedOrders
        );

        const summary: DriveManagementSummary = {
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
        };
        driveClientCache.set(cacheKey, summary, 60_000);
        return summary;
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('ড্রাইভ সারাংশ লোড করা যায়নি।');
      }
    }
  });
}

/**
 * Quota-optimized paginated Admin Drive Offers fetcher (15 items/page via startAfter cursor)
 */
export async function fetchAdminDriveOffersPage(
  params: DriveAdminOffersPageParams = {}
): Promise<DrivePaginatedPage<DriveOfferRecord>> {
  const pageSize = clampDrivePageSize(params.pageSize, 15, 10, 20);
  const cursor = params.cursor ? String(params.cursor).trim() : null;
  const operatorId = params.operatorId && params.operatorId !== 'all' ? params.operatorId : 'all';
  const category = params.category && params.category !== 'all' ? params.category : 'all';
  const status = params.status && params.status !== 'all' ? params.status : 'all';

  const cacheKey = `admin:offers:page:${pageSize}:${cursor || 'first'}:${operatorId}:${category}:${status}`;
  if (!params.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...(cached.value as DrivePaginatedPage<DriveOfferRecord>),
        fromCache: true,
        fetchedAt: cached.fetchedAt || new Date().toISOString(),
      };
    }
  }
  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = params.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    const idToken = await getValidIdTokenSafe(auth.currentUser);
    if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');

    try {
      const qs = new URLSearchParams();
      qs.set('pageSize', String(pageSize));
      if (cursor) qs.set('cursor', cursor);
      if (operatorId !== 'all') qs.set('operatorId', operatorId);
      if (category !== 'all') qs.set('category', category);
      if (status !== 'all') qs.set('status', status);
      if (params.forceRefresh) qs.set('refresh', '1');

      const res = await fetch(`/api/admin/drive-offer/offers?${qs.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        items?: DriveOfferRecord[];
        offers?: DriveOfferRecord[];
        pageSize?: number;
        hasMore?: boolean;
        nextCursor?: string | null;
        errorCode?: string;
        messageBn?: string;
      };
      if (
        res.status === 429 ||
        isDriveQuotaExceededError(payload.errorCode || payload.messageBn)
      ) {
        tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(payload.messageBn || 'অ্যাডমিন অনুমোদন প্রয়োজন।');
      }
      if (!res.ok || !payload.ok) {
        throw new Error(payload.messageBn || 'ড্রাইভ অফার তালিকা লোড করা যায়নি।');
      }
      const items = Array.isArray(payload.items)
        ? payload.items
        : Array.isArray(payload.offers)
          ? payload.offers
          : [];
      const nowIso = new Date().toISOString();
      const page: DrivePaginatedPage<DriveOfferRecord> = {
        items,
        pageSize,
        hasMore: Boolean(payload.hasMore),
        nextCursor: payload.nextCursor || null,
        fetchedAt: nowIso,
      };
      const meta = driveClientCache.set(cacheKey, page, 45_000);
      return { ...page, fromCache: false, fetchedAt: meta.fetchedAt };
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      // Single-field indexed cursor fallback via Firestore Web SDK
      try {
        const decoded = decodeDriveCursor(cursor);
        const constraints: QueryConstraint[] = [];
        const hasOp = operatorId !== 'all';
        const hasStatus = status !== 'all';
        const hasCat = category !== 'all';
        const hasSingleFilter = hasOp || hasStatus || hasCat;

        if (hasOp) {
          constraints.push(where('operatorId', '==', operatorId), orderBy(documentId(), 'asc'));
          if (decoded?.id) constraints.push(startAfter(decoded.id));
        } else if (hasStatus) {
          constraints.push(where('isActive', '==', status === 'active'), orderBy(documentId(), 'asc'));
          if (decoded?.id) constraints.push(startAfter(decoded.id));
        } else if (hasCat) {
          constraints.push(where('category', '==', category), orderBy(documentId(), 'asc'));
          if (decoded?.id) constraints.push(startAfter(decoded.id));
        } else {
          constraints.push(orderBy('sortOrder', 'asc'), orderBy(documentId(), 'asc'));
          if (decoded && typeof decoded.v === 'number') {
            constraints.push(startAfter(decoded.v, decoded.id));
          }
        }
        constraints.push(limit(pageSize + 1));

        const snap = await getDocs(query(collection(db, DRIVE_OFFERS_COLLECTION), ...constraints));
        const rawList: DriveOfferRecord[] = [];
        snap.forEach((docSnap) => {
          const mapped = mapOfferSnapshot(docSnap.data(), docSnap.id);
          if (mapped) rawList.push(mapped);
        });
        const hasMore = rawList.length > pageSize;
        const pageSlice = hasMore ? rawList.slice(0, pageSize) : rawList;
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
          if (hasOp && offer.operatorId !== operatorId) return false;
          if (hasCat && offer.category !== category) return false;
          if (status === 'active' && !offer.isActive) return false;
          if (status === 'inactive' && offer.isActive) return false;
          return true;
        });
        const page: DrivePaginatedPage<DriveOfferRecord> = {
          items: filtered,
          pageSize,
          hasMore,
          nextCursor,
          fetchedAt: new Date().toISOString(),
        };
        const meta = driveClientCache.set(cacheKey, page, 45_000);
        return { ...page, fromCache: false, fetchedAt: meta.fetchedAt };
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('ড্রাইভ অফার তালিকা লোড করা যায়নি।');
      }
    }
  });
}

/**
 * Quota-optimized paginated Admin Drive Orders fetcher (15 items/page via startAfter cursor)
 */
export async function fetchAdminDriveOrdersPage(
  params: DriveAdminOrdersPageParams = {}
): Promise<DrivePaginatedPage<DriveOrderRecord>> {
  const pageSize = clampDrivePageSize(params.pageSize, 15, 10, 20);
  const cursor = params.cursor ? String(params.cursor).trim() : null;
  const status = params.status && params.status !== 'all' ? params.status : 'all';
  const operatorId = params.operatorId && params.operatorId !== 'all' ? params.operatorId : 'all';
  const sortDir = params.sortDir === 'oldest' ? 'oldest' : 'newest';

  const cacheKey = `admin:orders:page:${pageSize}:${cursor || 'first'}:${status}:${operatorId}:${sortDir}`;
  if (!params.forceRefresh) {
    const cached = driveClientCache.get(cacheKey);
    if (cached.hit && cached.value) {
      return {
        ...(cached.value as DrivePaginatedPage<DriveOrderRecord>),
        fromCache: true,
        fetchedAt: cached.fetchedAt || new Date().toISOString(),
      };
    }
  }
  if (isQuotaCircuitOpen()) {
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }

  const runKey = params.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  return driveClientCoalescer.run(runKey, async () => {
    const idToken = await getValidIdTokenSafe(auth.currentUser);
    if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');

    try {
      const qs = new URLSearchParams();
      qs.set('pageSize', String(pageSize));
      if (cursor) qs.set('cursor', cursor);
      if (status !== 'all') qs.set('status', status);
      if (operatorId !== 'all') qs.set('operatorId', operatorId);
      qs.set('sortDir', sortDir);
      if (params.forceRefresh) qs.set('refresh', '1');

      const res = await fetch(`/api/admin/drive-offer/orders?${qs.toString()}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        items?: DriveOrderRecord[];
        orders?: DriveOrderRecord[];
        pageSize?: number;
        hasMore?: boolean;
        nextCursor?: string | null;
        errorCode?: string;
        messageBn?: string;
      };
      if (
        res.status === 429 ||
        isDriveQuotaExceededError(payload.errorCode || payload.messageBn)
      ) {
        tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(payload.messageBn || 'অ্যাডমিন অনুমোদন প্রয়োজন।');
      }
      if (!res.ok || !payload.ok) {
        throw new Error(payload.messageBn || 'অর্ডার তালিকা লোড করা যায়নি।');
      }
      const items = Array.isArray(payload.items)
        ? payload.items
        : Array.isArray(payload.orders)
          ? payload.orders
          : [];
      const page: DrivePaginatedPage<DriveOrderRecord> = {
        items,
        pageSize,
        hasMore: Boolean(payload.hasMore),
        nextCursor: payload.nextCursor || null,
        fetchedAt: new Date().toISOString(),
      };
      const meta = driveClientCache.set(cacheKey, page, 30_000);
      return { ...page, fromCache: false, fetchedAt: meta.fetchedAt };
    } catch (apiErr) {
      if (isDriveQuotaExceededError(apiErr) || isQuotaCircuitOpen()) {
        throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
      }
      // Single-field indexed cursor fallback via Firestore Web SDK
      try {
        const decoded = decodeDriveCursor(cursor);
        const constraints: QueryConstraint[] = [];
        const hasStatus = status !== 'all';
        const hasOp = operatorId !== 'all';
        const hasFilter = hasStatus || hasOp;
        const dir: 'asc' | 'desc' = sortDir === 'oldest' ? 'asc' : 'desc';

        if (hasStatus) {
          constraints.push(where('status', '==', status), orderBy(documentId(), 'asc'));
          if (decoded?.id) constraints.push(startAfter(decoded.id));
        } else if (hasOp) {
          constraints.push(where('operatorId', '==', operatorId), orderBy(documentId(), 'asc'));
          if (decoded?.id) constraints.push(startAfter(decoded.id));
        } else {
          constraints.push(orderBy('createdAt', dir), orderBy(documentId(), dir));
          if (decoded && typeof decoded.v === 'string') {
            constraints.push(startAfter(decoded.v, decoded.id));
          }
        }
        constraints.push(limit(pageSize + 1));

        const snap = await getDocs(query(collection(db, DRIVE_ORDERS_COLLECTION), ...constraints));
        const rawList: DriveOrderRecord[] = [];
        snap.forEach((docSnap) => {
          const mapped = mapOrderSnapshot(docSnap.data(), docSnap.id);
          if (mapped) rawList.push(mapped);
        });
        const hasMore = rawList.length > pageSize;
        const pageSlice = hasMore ? rawList.slice(0, pageSize) : rawList;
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
          if (hasStatus && order.status !== status) return false;
          if (hasOp && order.operatorId !== operatorId) return false;
          return true;
        });
        const items = hasFilter
          ? [...filtered].sort((a, b) =>
              sortDir === 'oldest'
                ? String(a.createdAt).localeCompare(String(b.createdAt))
                : String(b.createdAt).localeCompare(String(a.createdAt))
            )
          : filtered;
        const page: DrivePaginatedPage<DriveOrderRecord> = {
          items,
          pageSize,
          hasMore,
          nextCursor,
          fetchedAt: new Date().toISOString(),
        };
        const meta = driveClientCache.set(cacheKey, page, 30_000);
        return { ...page, fromCache: false, fetchedAt: meta.fetchedAt };
      } catch (sdkErr) {
        if (isDriveQuotaExceededError(sdkErr)) {
          throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
        }
        throw apiErr instanceof Error
          ? apiErr
          : new Error('অর্ডার তালিকা লোড করা যায়নি।');
      }
    }
  });
}

export function subscribeToAllDriveOperatorsForAdmin(
  onData: (operators: DriveOperatorRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isQuotaCircuitOpen()) {
    onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
    return () => {};
  }
  let isActive = true;
  const colRef = collection(db, DRIVE_OPERATORS_COLLECTION);
  const unsub = onSnapshot(
    colRef,
    (snap) => {
      if (!isActive) return;
      const list: DriveOperatorRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOperatorSnapshot(docSnap.data(), docSnap.id);
        if (mapped) list.push(mapped);
      });
      onData(sortOperators(list));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
        return;
      }
      fetchAdminDriveOperatorsCached()
        .then((ops) => {
          if (isActive) onData(ops);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(err, 'অপারেটর লোড করা যায়নি।')
              )
            );
          }
        });
    }
  );
  return () => {
    isActive = false;
    unsub();
  };
}

export async function fetchAllDriveOffersForAdminFromApi(): Promise<
  DriveOfferRecord[]
> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');
  const res = await fetch('/api/admin/drive-offer/offers', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    offers?: DriveOfferRecord[];
    errorCode?: string;
    messageBn?: string;
  };
  if (res.status === 429 || isDriveQuotaExceededError(payload.errorCode || payload.messageBn)) {
    tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'ড্রাইভ অফার তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.offers) ? payload.offers : [];
}

export function subscribeToAllDriveOffersForAdmin(
  onData: (offers: DriveOfferRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isQuotaCircuitOpen()) {
    onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
    return () => {};
  }
  let isActive = true;
  const colRef = collection(db, DRIVE_OFFERS_COLLECTION);
  const unsub = onSnapshot(
    colRef,
    (snap) => {
      if (!isActive) return;
      const list: DriveOfferRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOfferSnapshot(docSnap.data(), docSnap.id);
        if (mapped) list.push(mapped);
      });
      onData(sortOffers(list));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
        return;
      }
      fetchAllDriveOffersForAdminFromApi()
        .then((offers) => {
          if (isActive) onData(offers);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(err, 'অফার তালিকা লোড করা যায়নি।')
              )
            );
          }
        });
    }
  );
  return () => {
    isActive = false;
    unsub();
  };
}

export async function fetchAllDriveOrdersForAdminFromApi(): Promise<
  DriveOrderRecord[]
> {
  const idToken = await getValidIdTokenSafe(auth.currentUser);
  if (!idToken) throw new Error('অ্যাডমিন অনুমোদন টোকেন পাওয়া যায়নি।');
  const res = await fetch('/api/admin/drive-offer/orders', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });
  const payload = (await res.json().catch(() => ({}))) as DriveOrderListResponse;
  if (res.status === 429 || isDriveQuotaExceededError(payload.errorCode || payload.messageBn)) {
    tripQuotaCircuitBreaker(payload.messageBn || 'RESOURCE_EXHAUSTED');
    throw new Error(QUOTA_EXHAUSTED_MESSAGE_BN);
  }
  if (!res.ok || !payload.ok) {
    throw new Error(payload.messageBn || 'অর্ডার তালিকা লোড করা যায়নি।');
  }
  return Array.isArray(payload.orders) ? payload.orders : [];
}

export function subscribeToAllDriveOrdersForAdmin(
  onData: (orders: DriveOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isQuotaCircuitOpen()) {
    onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
    return () => {};
  }
  let isActive = true;
  const colRef = collection(db, DRIVE_ORDERS_COLLECTION);
  const unsub = onSnapshot(
    colRef,
    (snap) => {
      if (!isActive) return;
      const list: DriveOrderRecord[] = [];
      snap.forEach((docSnap) => {
        const mapped = mapOrderSnapshot(docSnap.data(), docSnap.id);
        if (mapped) list.push(mapped);
      });
      onData(sortOrdersNewestFirst(list));
    },
    (err) => {
      if (!isActive) return;
      if (isDriveQuotaExceededError(err)) {
        onError?.(new Error(QUOTA_EXHAUSTED_MESSAGE_BN));
        return;
      }
      fetchAllDriveOrdersForAdminFromApi()
        .then((orders) => {
          if (isActive) onData(orders);
        })
        .catch(() => {
          if (isActive) {
            onError?.(
              new Error(
                formatDriveErrorMessageBn(err, 'অর্ডার তালিকা লোড করা যায়নি।')
              )
            );
          }
        });
    }
  );
  return () => {
    isActive = false;
    unsub();
  };
}

export async function adminSaveDriveOperator(
  input: DriveOperatorSaveInput
): Promise<DriveOperatorSaveResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'অপারেটর সংরক্ষণ করতে অ্যাডমিন লগইন প্রয়োজন।',
    };
  }

  try {
    const res = await fetch('/api/admin/drive-offer/operators/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await res
      .json()
      .catch(() => null)) as DriveOperatorSaveResponse | null;
    if (payload && payload.ok && payload.operator) {
      invalidateAdminDriveCaches({ operators: true });
      triggerDriveSyncRefresh();
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback below to direct Firestore client write
  }

  try {
    const slugBase = String(input.slug || input.operatorId || input.name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const operatorId = input.operatorId?.trim() || slugBase || `op_${Date.now()}`;
    const opRef = doc(db, DRIVE_OPERATORS_COLLECTION, operatorId);
    let existingCreatedAt = '';
    try {
      const snap = await getDoc(opRef);
      if (snap.exists()) existingCreatedAt = toIsoDate(snap.data()?.createdAt);
    } catch {
      // Ignore
    }
    const nowIso = new Date().toISOString();
    const record: DriveOperatorRecord = {
      operatorId,
      name: input.name.trim(),
      nameBn: (input.nameBn || input.name).trim(),
      shortCode: input.shortCode.trim().toUpperCase(),
      slug: (input.slug || operatorId).trim().toLowerCase(),
      logoUrl: (input.logoUrl || '').trim(),
      brandColor: input.brandColor || '#EA580C',
      isActive: Boolean(input.isActive),
      sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
      updatedByUid: user.uid,
      ...(user.email ? { updatedByEmail: user.email } : {}),
      createdAt: existingCreatedAt || nowIso,
      updatedAt: nowIso,
    };
    await setDoc(opRef, record);
    invalidateAdminDriveCaches({ operators: true });
    triggerDriveSyncRefresh();
    return {
      ok: true,
      operator: record,
      messageBn: `অপারেটর "${record.name}" সংরক্ষিত হয়েছে।`,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'OPERATOR_SAVE_FAILED',
      messageBn: formatDriveErrorMessageBn(
        err,
        'অপারেটর সংরক্ষণ করা যায়নি।'
      ),
    };
  }
}

export async function adminSeedDefaultDriveOperators(): Promise<{
  ok: boolean;
  operators: DriveOperatorRecord[];
  messageBn: string;
}> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      operators: [],
      messageBn: 'অ্যাডমিন লগইন প্রয়োজন।',
    };
  }
  const res = await fetch('/api/admin/drive-offer/operators/seed-defaults', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({}),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    operators?: DriveOperatorRecord[];
    messageBn?: string;
  };
  if (payload.ok) {
    invalidateAdminDriveCaches({ operators: true });
    triggerDriveSyncRefresh();
  }
  return {
    ok: Boolean(payload.ok),
    operators: Array.isArray(payload.operators) ? payload.operators : [],
    messageBn:
      payload.messageBn ||
      (payload.ok ? 'ডিফল্ট অপারেটর সিড সম্পন্ন।' : 'অপারেটর সিড করা যায়নি।'),
  };
}

export async function adminDeleteDriveOperator(operatorId: string): Promise<{
  ok: boolean;
  messageBn: string;
}> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return { ok: false, messageBn: 'অ্যাডমিন লগইন প্রয়োজন।' };
  }
  try {
    const res = await fetch('/api/admin/drive-offer/operators/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ operatorId }),
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      messageBn?: string;
    } | null;
    if (payload && payload.ok) {
      invalidateAdminDriveCaches({ operators: true });
      triggerDriveSyncRefresh();
      return { ok: true, messageBn: payload.messageBn || 'অপারেটর মুছে ফেলা হয়েছে।' };
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return { ok: false, messageBn: payload.messageBn || 'মুছে ফেলা যায়নি।' };
    }
  } catch {
    // Fallback
  }
  try {
    await deleteDoc(doc(db, DRIVE_OPERATORS_COLLECTION, operatorId));
    invalidateAdminDriveCaches({ operators: true });
    triggerDriveSyncRefresh();
    return { ok: true, messageBn: 'অপারেটর মুছে ফেলা হয়েছে।' };
  } catch (err) {
    return {
      ok: false,
      messageBn: formatDriveErrorMessageBn(err, 'অপারেটর ডিলিট করা যায়নি।'),
    };
  }
}

export async function adminSaveDriveOffer(
  input: DriveOfferSaveInput
): Promise<DriveOfferSaveResponse> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      messageBn: 'অফার সংরক্ষণ করতে অ্যাডমিন লগইন প্রয়োজন।',
    };
  }

  try {
    const res = await fetch('/api/admin/drive-offer/offers/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await res
      .json()
      .catch(() => null)) as DriveOfferSaveResponse | null;
    if (payload && payload.ok && payload.offer) {
      invalidateAdminDriveCaches({ offers: true });
      triggerDriveSyncRefresh();
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback to client SDK below
  }

  try {
    const offerId =
      input.offerId?.trim() ||
      `DRVOFF-${Date.now().toString(36).toUpperCase()}-${Math.random()
        .toString(36)
        .slice(2, 6)
        .toUpperCase()}`;
    const offerRef = doc(db, DRIVE_OFFERS_COLLECTION, offerId);
    let existingCreatedAt = '';
    try {
      const snap = await getDoc(offerRef);
      if (snap.exists()) existingCreatedAt = toIsoDate(snap.data()?.createdAt);
    } catch {
      // Ignore
    }
    let opName = input.operatorId;
    let opLogo = '';
    try {
      const opSnap = await getDoc(doc(db, DRIVE_OPERATORS_COLLECTION, input.operatorId));
      if (opSnap.exists()) {
        opName = String(opSnap.data()?.name || input.operatorId);
        opLogo = String(opSnap.data()?.logoUrl || '');
      }
    } catch {
      // Ignore
    }
    const nowIso = new Date().toISOString();
    const record: DriveOfferRecord = {
      offerId,
      operatorId: input.operatorId.trim(),
      operatorNameSnapshot: opName,
      operatorLogoSnapshot: opLogo,
      category: input.category,
      offerName: input.offerName.trim(),
      internetAmount: (input.internetAmount || '').trim(),
      minuteAmount: (input.minuteAmount || '').trim(),
      smsAmount: (input.smsAmount || '').trim(),
      validity: (input.validity || '').trim(),
      cashbackText: (input.cashbackText || '').trim(),
      packageCode: (input.packageCode || '').trim(),
      sellingPriceBdt: Math.round(Number(input.sellingPriceBdt) * 100) / 100,
      simType: input.simType,
      description: (input.description || '').trim(),
      isActive: Boolean(input.isActive),
      sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
      updatedByUid: user.uid,
      ...(user.email ? { updatedByEmail: user.email } : {}),
      createdAt: existingCreatedAt || nowIso,
      updatedAt: nowIso,
    };
    await setDoc(offerRef, record);
    invalidateAdminDriveCaches({ offers: true });
    triggerDriveSyncRefresh();
    return {
      ok: true,
      offer: record,
      messageBn: `ড্রাইভ অফার "${record.offerName}" সফলভাবে সংরক্ষিত হয়েছে।`,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'OFFER_SAVE_FAILED',
      messageBn: formatDriveErrorMessageBn(
        err,
        'ড্রাইভ অফার সংরক্ষণ করা যায়নি।'
      ),
    };
  }
}

export async function adminDeleteDriveOffer(offerId: string): Promise<{
  ok: boolean;
  messageBn: string;
}> {
  const user = auth.currentUser;
  const idToken = await getValidIdTokenSafe(user);
  if (!user || !idToken) {
    return { ok: false, messageBn: 'অ্যাডমিন লগইন প্রয়োজন।' };
  }
  try {
    const res = await fetch('/api/admin/drive-offer/offers/delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ offerId }),
    });
    const payload = (await res.json().catch(() => null)) as {
      ok?: boolean;
      messageBn?: string;
    } | null;
    if (payload && payload.ok) {
      invalidateAdminDriveCaches({ offers: true });
      triggerDriveSyncRefresh();
      return { ok: true, messageBn: payload.messageBn || 'অফারটি মুছে ফেলা হয়েছে।' };
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return { ok: false, messageBn: payload.messageBn || 'মুছে ফেলা যায়নি।' };
    }
  } catch {
    // Fallback
  }
  try {
    await deleteDoc(doc(db, DRIVE_OFFERS_COLLECTION, offerId));
    invalidateAdminDriveCaches({ offers: true });
    triggerDriveSyncRefresh();
    return { ok: true, messageBn: 'অফারটি মুছে ফেলা হয়েছে।' };
  } catch (err) {
    return {
      ok: false,
      messageBn: formatDriveErrorMessageBn(err, 'অফারটি ডিলিট করা যায়নি।'),
    };
  }
}

export async function adminUpdateDriveOrderStatus(
  input: DriveOrderStatusUpdateInput
): Promise<DriveOrderStatusUpdateResponse> {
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
    const res = await fetch('/api/admin/drive-offer/orders/update-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await res
      .json()
      .catch(() => null)) as DriveOrderStatusUpdateResponse | null;
    if (payload && payload.ok && payload.order) {
      invalidateAdminDriveCaches({ orders: true });
      triggerDriveSyncRefresh();
      return payload;
    }
    if (payload && res.status >= 400 && res.status < 500) {
      return payload;
    }
  } catch {
    // Fallback below
  }

  try {
    const orderRef = doc(db, DRIVE_ORDERS_COLLECTION, input.orderId.trim());
    const snap = await getDoc(orderRef);
    if (!snap.exists()) {
      return {
        ok: false,
        errorCode: 'ORDER_NOT_FOUND',
        messageBn: 'অর্ডারটি ডাটাবেসে পাওয়া যায়নি।',
      };
    }
    const existing = mapOrderSnapshot(snap.data(), snap.id);
    if (!existing) {
      return {
        ok: false,
        errorCode: 'INVALID_ORDER',
        messageBn: 'অর্ডারের তথ্য সঠিক নয়।',
      };
    }
    const nowIso = new Date().toISOString();
    const updated: DriveOrderRecord = {
      ...existing,
      status: input.status,
      paymentStatus:
        input.status === 'Completed'
          ? 'Paid'
          : input.status === 'Failed'
            ? 'Failed'
            : input.status === 'Cancelled'
              ? 'Cancelled'
              : 'Pending',
      adminNote:
        input.adminNote !== undefined
          ? input.adminNote.trim().slice(0, 1000)
          : existing.adminNote,
      statusHistory: [
        ...(existing.statusHistory || []),
        {
          status: input.status,
          previousStatus: existing.status,
          note:
            input.adminNote?.trim() ||
            `স্ট্যাটাস "${existing.status}" থেকে "${input.status}"-এ আপডেট করা হয়েছে।`,
          changedByUid: user.uid,
          changedByEmail: user.email || '',
          actorRole: 'admin',
          changedAt: nowIso,
        },
      ],
      updatedAt: nowIso,
    };
    await setDoc(orderRef, updated);
    invalidateAdminDriveCaches({ orders: true });
    triggerDriveSyncRefresh();
    return {
      ok: true,
      order: updated,
      messageBn: `অর্ডার #${updated.orderId} এখন "${updated.status}" অবস্থায় রয়েছে।`,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'ORDER_UPDATE_FAILED',
      messageBn: formatDriveErrorMessageBn(
        err,
        'অর্ডারের স্ট্যাটাস আপডেট করা যায়নি।'
      ),
    };
  }
}

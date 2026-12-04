import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  createSharedMulticastSubscription,
  db,
  isFirestoreQuotaError,
  isQuotaCircuitOpen,
} from './firebaseClient';
import {
  FranchisingItem,
  FreelancingItem,
  ProductItem,
} from '../types/commerce';
import { getEffectiveFreelancingItemPrices } from './freelancingService';
import { getEffectiveFranchisingItemPrices } from './franchisingService';

const FAVORITES_CACHE_KEY_PREFIX = 'alfatiha_favorites_';
const FAVORITES_RECORDS_CACHE_KEY_PREFIX = 'alfatiha_favorites_records_';

export type FavoriteItemSource = 'product' | 'freelancing' | 'franchising';

export interface FavoriteItemMetadata {
  itemType?: FavoriteItemSource;
  itemName?: string;
  imageUrl?: string;
  priceBdt?: number;
  categoryName?: string;
}

export interface UserFavoriteRecord {
  productId: string;
  itemType?: FavoriteItemSource;
  addedAtMs: number;
  metadata?: FavoriteItemMetadata;
}

export interface ResolvedFavoriteEntry {
  id: string;
  source: FavoriteItemSource;
  name: string;
  imageUrl: string;
  priceBdt: number;
  retailPriceBdt?: number;
  categoryName: string;
  subtitle?: string;
  isAvailable: boolean;
  addedAtMs: number;
  product?: ProductItem;
  freelancingItem?: FreelancingItem;
  franchisingItem?: FranchisingItem;
}

export function getCachedFavorites(uid: string): string[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${FAVORITES_CACHE_KEY_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
      }
    }
  } catch {
    // Ignore JSON error
  }
  return [];
}

export function setCachedFavorites(uid: string, productIds: string[]): void {
  if (!uid) return;
  try {
    const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
    localStorage.setItem(
      `${FAVORITES_CACHE_KEY_PREFIX}${uid}`,
      JSON.stringify(uniqueIds)
    );
  } catch {
    // Ignore storage quota error
  }
}

export function getCachedFavoriteRecords(uid: string): UserFavoriteRecord[] {
  if (!uid) return [];
  try {
    const raw = localStorage.getItem(`${FAVORITES_RECORDS_CACHE_KEY_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (r): r is UserFavoriteRecord =>
            Boolean(r) && typeof r.productId === 'string' && r.productId.trim().length > 0
        );
      }
    }
  } catch {
    // Ignore JSON error
  }
  // Fallback from legacy ID list if records cache doesn't exist yet
  return getCachedFavorites(uid).map((productId) => ({
    productId,
    addedAtMs: 0,
  }));
}

export function setCachedFavoriteRecords(uid: string, records: UserFavoriteRecord[]): void {
  if (!uid) return;
  try {
    localStorage.setItem(
      `${FAVORITES_RECORDS_CACHE_KEY_PREFIX}${uid}`,
      JSON.stringify(records)
    );
    setCachedFavorites(
      uid,
      records.map((r) => r.productId)
    );
  } catch {
    // Ignore storage quota error
  }
}

function normalizeAddedAtMs(rawAddedAt: unknown): number {
  if (!rawAddedAt) return 0;
  if (typeof rawAddedAt === 'number' && Number.isFinite(rawAddedAt)) {
    return rawAddedAt;
  }
  if (typeof rawAddedAt === 'string') {
    const parsed = Date.parse(rawAddedAt);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof rawAddedAt === 'object') {
    const maybeTimestamp = rawAddedAt as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTimestamp.toMillis === 'function') {
      return maybeTimestamp.toMillis();
    }
    if (typeof maybeTimestamp.seconds === 'number') {
      return maybeTimestamp.seconds * 1000;
    }
  }
  return 0;
}

/**
 * Real-time subscription to authenticated user's private favorites records (ordered newest first).
 * Uses a single per-UID shared multicast stream so multiple subscribers never open duplicate listeners,
 * and automatically tears down on logout or account switch via `favorites:uid=<uid>` channel cleanup.
 */
export function subscribeToUserFavoriteRecords(
  uid: string,
  onRecordsChange: (records: UserFavoriteRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    onRecordsChange([]);
    return () => {};
  }

  const getInitial = () => getCachedFavoriteRecords(cleanUid);

  if (isQuotaCircuitOpen()) {
    onRecordsChange(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<UserFavoriteRecord[]>({
    key: `favorites:uid=${cleanUid}`,
    getInitialValue: getInitial,
    onData: onRecordsChange,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }

      const colRef = collection(db, 'users', cleanUid, 'favorites');
      return onSnapshot(
        colRef,
        (snapshot) => {
          const records: UserFavoriteRecord[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as Record<string, unknown> | undefined;
            const itemType =
              data?.itemType === 'product' ||
              data?.itemType === 'freelancing' ||
              data?.itemType === 'franchising'
                ? data.itemType
                : undefined;
            const metadata: FavoriteItemMetadata | undefined =
              data && (itemType || typeof data.itemName === 'string')
                ? {
                    itemType,
                    itemName: typeof data.itemName === 'string' ? data.itemName : undefined,
                    imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : undefined,
                    priceBdt: typeof data.priceBdt === 'number' ? data.priceBdt : undefined,
                    categoryName: typeof data.categoryName === 'string' ? data.categoryName : undefined,
                  }
                : undefined;

            records.push({
              productId: docSnap.id,
              itemType,
              addedAtMs: normalizeAddedAtMs(data?.addedAt),
              metadata,
            });
          });

          records.sort((a, b) => b.addedAtMs - a.addedAtMs);
          setCachedFavoriteRecords(cleanUid, records);
          emit(records);
        },
        (error) => {
          isFirestoreQuotaError(error);
          emit(getInitial());
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );
    },
  });
}

/**
 * Real-time subscription to authenticated user's private favorites list
 */
export function subscribeToUserFavorites(
  uid: string,
  onFavoritesChange: (productIds: string[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!uid) {
    onFavoritesChange([]);
    return () => {};
  }

  return subscribeToUserFavoriteRecords(
    uid,
    (records) => {
      onFavoritesChange(records.map((r) => r.productId));
    },
    onError
  );
}

/**
 * Toggle favorite state for any platform product or service in Firestore
 * Strictly stored under /users/{uid}/favorites/{productId}
 * @returns boolean new favorite status (true if added, false if removed)
 */
export async function toggleProductFavorite(
  uid: string,
  productId: string,
  currentIsFavorite: boolean,
  metadata?: FavoriteItemMetadata
): Promise<boolean> {
  if (!uid || !productId) {
    throw new Error('ফেভারিট ফিচার ব্যবহার করতে অনুগ্রহ করে লগইন করুন।');
  }

  const favDocRef = doc(db, 'users', uid, 'favorites', productId);

  if (currentIsFavorite) {
    // Remove from favorites
    await deleteDoc(favDocRef);
    const nextRecords = getCachedFavoriteRecords(uid).filter(
      (r) => r.productId !== productId
    );
    setCachedFavoriteRecords(uid, nextRecords);
    return false;
  } else {
    // Add to favorites (preserve minimal compatible fields + optional source metadata)
    const payload: Record<string, unknown> = {
      productId,
      addedAt: serverTimestamp(),
    };
    if (metadata?.itemType) payload.itemType = metadata.itemType;
    if (metadata?.itemName) payload.itemName = metadata.itemName.slice(0, 180);
    if (metadata?.imageUrl) payload.imageUrl = metadata.imageUrl.slice(0, 2000);
    if (typeof metadata?.priceBdt === 'number' && Number.isFinite(metadata.priceBdt)) {
      payload.priceBdt = metadata.priceBdt;
    }
    if (metadata?.categoryName) payload.categoryName = metadata.categoryName.slice(0, 120);

    await setDoc(favDocRef, payload);

    const existingRecords = getCachedFavoriteRecords(uid).filter(
      (r) => r.productId !== productId
    );
    const nextRecords: UserFavoriteRecord[] = [
      {
        productId,
        itemType: metadata?.itemType,
        addedAtMs: Date.now(),
        metadata,
      },
      ...existingRecords,
    ];
    setCachedFavoriteRecords(uid, nextRecords);
    return true;
  }
}

/**
 * Unified pure resolver: combines user's favorite IDs/records with live catalogs from
 * regular Dropshipping products, Freelancing Hub digital products/services, and Franchising.
 */
export function resolveGlobalFavorites(params: {
  favoriteIds?: string[];
  favoriteRecords?: UserFavoriteRecord[];
  products: ProductItem[];
  freelancingItems: FreelancingItem[];
  franchisingItems?: FranchisingItem[];
}): ResolvedFavoriteEntry[] {
  const {
    favoriteIds = [],
    favoriteRecords = [],
    products,
    freelancingItems,
    franchisingItems = [],
  } = params;

  // Build ordered lookup map (prefer favoriteRecords ordering & metadata if provided)
  const recordById = new Map<string, UserFavoriteRecord>();
  for (const rec of favoriteRecords) {
    if (rec?.productId) {
      recordById.set(rec.productId, rec);
    }
  }

  const orderedIds: string[] = [];
  const seenIds = new Set<string>();
  for (const rec of favoriteRecords) {
    if (rec?.productId && !seenIds.has(rec.productId)) {
      seenIds.add(rec.productId);
      orderedIds.push(rec.productId);
    }
  }
  for (const id of favoriteIds) {
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      orderedIds.push(id);
    }
  }

  if (orderedIds.length === 0) return [];

  const productById = new Map<string, ProductItem>();
  for (const p of products) {
    if (p?.id && (!p.publicationStatus || p.publicationStatus === 'published')) {
      productById.set(p.id, p);
    }
  }

  const freelancingById = new Map<string, FreelancingItem>();
  for (const item of freelancingItems) {
    if (item?.itemId && item.publicationStatus === 'published') {
      freelancingById.set(item.itemId, item);
    }
  }

  const franchisingById = new Map<string, FranchisingItem>();
  for (const item of franchisingItems) {
    if (item?.itemId && item.publicationStatus === 'published') {
      franchisingById.set(item.itemId, item);
    }
  }

  const resolved: ResolvedFavoriteEntry[] = [];

  for (const id of orderedIds) {
    const rec = recordById.get(id);
    const addedAtMs = rec?.addedAtMs || 0;
    const preferredSource = rec?.itemType || rec?.metadata?.itemType;

    // Helper mappers per source
    const matchProduct = (): ResolvedFavoriteEntry | null => {
      const p = productById.get(id);
      if (!p) return null;
      const isAvailable =
        p.stockStatus !== 'out_of_stock' &&
        (typeof p.stockQuantity !== 'number' || p.stockQuantity > 0);
      return {
        id: p.id,
        source: 'product',
        name: p.name,
        imageUrl: p.mainImage || p.imageUrl || p.additionalImages?.[0] || '',
        priceBdt: p.resellerBasePriceBdt,
        retailPriceBdt: p.suggestedCustomerPriceBdt,
        categoryName: p.category || 'ড্রপশিপিং পণ্য',
        subtitle: p.subcategory || undefined,
        isAvailable,
        addedAtMs,
        product: p,
      };
    };

    const matchFreelancing = (): ResolvedFavoriteEntry | null => {
      const item = freelancingById.get(id);
      if (!item) return null;
      const prices = getEffectiveFreelancingItemPrices(item);
      return {
        id: item.itemId,
        source: 'freelancing',
        name: item.name,
        imageUrl: item.imageUrl || item.galleryUrls?.[0] || '',
        priceBdt: prices.minResellerPriceBdt,
        retailPriceBdt: prices.regularPriceBdt > prices.minResellerPriceBdt ? prices.regularPriceBdt : undefined,
        categoryName: item.categoryName || 'ফ্রিল্যান্সিং হাব',
        subtitle: item.shortDescription || undefined,
        isAvailable: item.availabilityStatus !== 'unavailable',
        addedAtMs,
        freelancingItem: item,
      };
    };

    const matchFranchising = (): ResolvedFavoriteEntry | null => {
      const item = franchisingById.get(id);
      if (!item) return null;
      const prices = getEffectiveFranchisingItemPrices(item);
      return {
        id: item.itemId,
        source: 'franchising',
        name: item.name,
        imageUrl: item.imageUrl || item.galleryUrls?.[0] || '',
        priceBdt: prices.minResellerPriceBdt,
        retailPriceBdt: prices.regularPriceBdt > prices.minResellerPriceBdt ? prices.regularPriceBdt : undefined,
        categoryName: item.categoryName || 'ফ্র্যাঞ্চাইজিং',
        subtitle: item.shortDescription || undefined,
        isAvailable: item.availabilityStatus !== 'unavailable',
        addedAtMs,
        franchisingItem: item,
      };
    };

    let entry: ResolvedFavoriteEntry | null = null;
    if (preferredSource === 'freelancing') {
      entry = matchFreelancing() || matchProduct() || matchFranchising();
    } else if (preferredSource === 'franchising') {
      entry = matchFranchising() || matchFreelancing() || matchProduct();
    } else {
      entry = matchProduct() || matchFreelancing() || matchFranchising();
    }

    if (entry) {
      resolved.push(entry);
    }
  }

  return resolved;
}

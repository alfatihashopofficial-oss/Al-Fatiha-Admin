import {
  DocumentData,
  QueryDocumentSnapshot,
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CursorPageResult,
  RequestCoalescer,
  TtlReadCache,
  normalizeSafePageSize,
  sliceCursorPageDocs,
} from '../utils/firestoreReadOptimizer';
import {
  OperationType,
  auth,
  createSharedMulticastSubscription,
  db,
  getValidIdTokenSafe,
  handleFirestoreError,
  isFirestoreQuotaError,
  isOfflineOrTokenServiceError,
  isQuotaCircuitOpen,
} from './firebaseClient';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  isCurrentFirebaseUserVerifiedSuperAdmin,
  recordAdminAuditLog,
} from './adminService';
import {
  FreelancingCategory,
  FreelancingCategoryBanner,
  FreelancingCategoryBannerActionType,
  FreelancingItem,
  FreelancingItemAvailability,
  FreelancingOrderInternalNoteEntry,
  FreelancingOrderInternalNoteRecord,
  FreelancingOrderPaymentMethod,
  FreelancingOrderRecord,
  FreelancingOrderStatus,
  FreelancingPackageOption,
  FreelancingPrivateSecret,
  FreelancingPublicationStatus,
} from '../types/commerce';
import {
  FRANCHISING_CATEGORIES_COLLECTION,
  FRANCHISING_ITEMS_COLLECTION,
  FRANCHISING_ORDERS_COLLECTION,
  FRANCHISING_ORDER_INTERNAL_NOTES_COLLECTION,
  FRANCHISING_PRIVATE_SECRETS_COLLECTION,
  buildPhase1CompatibleFranchisingCategoryRecord,
  buildPhase1CompatibleFranchisingItemRecord,
  computeFranchisingDiscountPercent,
  decodeFranchisingCategoryBannerFromDescription,
  decodeFranchisingItemMetaFromDescription,
  getEffectiveFranchisingItemPrices,
  isFreelancingNamespaceDocId,
  isSafeBannerDestinationUrl,
  mapDocToFranchisingCategory,
  mapDocToFranchisingItem,
  mapDocToFranchisingOrder,
  normalizeTimestampToIso,
  sanitizeFranchisingSlug,
  subscribeToSharedAdminFranchisingCategoriesRaw,
  subscribeToSharedAdminFranchisingItemsRaw,
  subscribeToSharedAdminFranchisingOrdersRaw,
  subscribeToSharedAdminFranchisingPrivateSecretsRaw,
  subscribeToSharedEnabledFranchisingCategoriesRaw,
  subscribeToSharedPublishedFranchisingItemsRaw,
  subscribeToSharedUserFranchisingOrdersRaw,
} from './franchisingService';

export {
  computeFranchisingDiscountPercent as computeFreelancingDiscountPercent,
  getEffectiveFranchisingItemPrices as getEffectiveFreelancingItemPrices,
  isSafeBannerDestinationUrl as isSafeFreelancingBannerDestinationUrl,
};

import {
  FREELANCING_STARTER_REGISTRY_DOC_ID,
  STARTER_FREELANCING_CATEGORIES,
  STARTER_FREELANCING_CATEGORY_ID_SET,
  STARTER_FREELANCING_ITEMS,
  STARTER_FREELANCING_ITEM_ID_SET,
  parseFreelancingStarterRegistryDoc,
  type FreelancingStarterRegistryState,
} from '../shared/freelancingStarterData';

export {
  FREELANCING_STARTER_REGISTRY_DOC_ID,
  STARTER_FREELANCING_CATEGORIES,
  STARTER_FREELANCING_ITEMS,
  parseFreelancingStarterRegistryDoc,
  type FreelancingStarterRegistryState,
};

export type FreelancingSortOption = 'display_order' | 'price_asc' | 'price_desc' | 'newest';

const FIRESTORE_REST_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

// Starter categories, items, ID sets, and registry state types are imported & re-exported from ../shared/freelancingStarterData
// ============================================================================
// FIRESTORE-BACKED STARTER VISIBILITY REGISTRY & READ CACHE
// ============================================================================

let latestStarterRegistry: FreelancingStarterRegistryState = {
  h: [],
  d: [],
  hc: [],
  dc: [],
};
let latestRegistryUpdatedAt = '';
let latestRegistryCreatedAt = '';
let hasSyncedRegistryFromFirestore = false;

const knownExistingCategoryIds = new Set<string>();
const knownCategoryMeta = new Map<
  string,
  { createdAt: string; createdByEmail?: string }
>();
const knownItemMeta = new Map<
  string,
  { createdAt: string; createdByUid: string; createdByEmail: string }
>();

const starterRegistryListeners = new Set<() => void>();
const secretsSyncListeners = new Set<() => void>();

function notifyStarterRegistryListeners(): void {
  starterRegistryListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

// Starter registry parser imported from ../shared/freelancingStarterData

function applyRegistryDocFromFirestore(raw: Record<string, unknown>): void {
  const parsed = parseFreelancingStarterRegistryDoc(raw);
  const incomingUpdatedAt = normalizeTimestampToIso(raw.updatedAt);
  latestStarterRegistry = parsed;
  hasSyncedRegistryFromFirestore = true;
  if (incomingUpdatedAt) latestRegistryUpdatedAt = incomingUpdatedAt;
  if (raw.createdAt) latestRegistryCreatedAt = normalizeTimestampToIso(raw.createdAt);
  notifyStarterRegistryListeners();
}

function serializeStarterRegistryDescription(state: FreelancingStarterRegistryState): string {
  const compact: Record<string, string[]> = {};
  if (state.h.length > 0) compact.h = state.h;
  if (state.d.length > 0) compact.d = state.d;
  if (state.hc.length > 0) compact.hc = state.hc;
  if (state.dc.length > 0) compact.dc = state.dc;
  return JSON.stringify(compact).slice(0, 1000);
}

export function resetFreelancingRuntimeStateForTests(): void {
  latestStarterRegistry = { h: [], d: [], hc: [], dc: [] };
  latestRegistryUpdatedAt = '';
  latestRegistryCreatedAt = '';
  hasSyncedRegistryFromFirestore = false;
  knownExistingCategoryIds.clear();
  knownCategoryMeta.clear();
  knownItemMeta.clear();
}

export function mergeWithCoreFreelancingCategories(
  firestoreCategories: FreelancingCategory[],
  includeDisabled = false,
  registryOverride?: FreelancingStarterRegistryState
): FreelancingCategory[] {
  const registry = registryOverride || latestStarterRegistry;
  const deletedSet = new Set(registry.dc);
  const disabledSet = new Set(registry.hc);

  const byId = new Map<string, FreelancingCategory>();

  // 1. Seed 4 core categories first (unless deleted/disabled in Firestore registry)
  for (const core of STARTER_FREELANCING_CATEGORIES) {
    if (deletedSet.has(core.categoryId)) continue;
    byId.set(core.categoryId, {
      ...core,
      enabled: !disabledSet.has(core.categoryId),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  }

  // 2. Apply live Firestore category documents
  for (const cat of firestoreCategories) {
    if (
      !cat ||
      !cat.categoryId ||
      cat.categoryId === FREELANCING_STARTER_REGISTRY_DOC_ID ||
      !isFreelancingNamespaceDocId(cat.categoryId)
    ) {
      continue;
    }
    if (deletedSet.has(cat.categoryId)) continue;
    const coreMatch = STARTER_FREELANCING_CATEGORIES.find(
      (c) => c.categoryId === cat.categoryId
    );
    byId.set(cat.categoryId, {
      ...cat,
      enabled: disabledSet.has(cat.categoryId) ? false : cat.enabled,
      banner: cat.banner !== undefined ? cat.banner : coreMatch?.banner,
    });
  }

  const merged = Array.from(byId.values());
  const filtered = includeDisabled ? merged : merged.filter((c) => c.enabled !== false);
  return filtered.sort(
    (a, b) => a.orderIndex - b.orderIndex || a.nameEn.localeCompare(b.nameEn)
  );
}

export function mergeWithStarterFreelancingItems(
  firestoreItems: FreelancingItem[],
  includeDraftAndDisabled = false,
  registryOverride?: FreelancingStarterRegistryState
): FreelancingItem[] {
  const registry = registryOverride || latestStarterRegistry;
  const hiddenSet = new Set(registry.h);
  const deletedSet = new Set(registry.d);

  const byId = new Map<string, FreelancingItem>();
  const starterById = new Map<
    string,
    Omit<
      FreelancingItem,
      | 'createdAt'
      | 'updatedAt'
      | 'createdByUid'
      | 'createdByEmail'
      | 'updatedByEmail'
      | 'enabled'
      | 'publicationStatus'
      | 'availabilityStatus'
    >
  >();

  // 1. Seed starter catalog items (respecting Firestore visibility/delete registry)
  for (const starter of STARTER_FREELANCING_ITEMS) {
    starterById.set(starter.itemId, starter);
    if (deletedSet.has(starter.itemId)) continue;
    const isHidden = hiddenSet.has(starter.itemId);
    byId.set(starter.itemId, {
      ...starter,
      packages: starter.packages.map((p) => ({ ...p })),
      galleryUrls: starter.galleryUrls ? [...starter.galleryUrls] : undefined,
      availabilityStatus: 'available',
      enabled: true,
      publicationStatus: isHidden ? 'draft' : 'published',
      createdByUid: 'system-freelancing-seed',
      createdByEmail: BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
      updatedByEmail: BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  }

  // 2. Apply live Firestore documents
  for (const item of firestoreItems) {
    if (!item || !item.itemId || !isFreelancingNamespaceDocId(item.itemId)) continue;
    if (deletedSet.has(item.itemId)) continue;
    if (hiddenSet.has(item.itemId) && !includeDraftAndDisabled) {
      byId.delete(item.itemId);
      continue;
    }
    const starterRef = starterById.get(item.itemId);
    const isSystemSeededUnedited =
      starterRef &&
      (item.createdByUid === 'system-freelancing-seed' ||
        item.imageUrl?.includes('images.unsplash.com'));
    byId.set(
      item.itemId,
      isSystemSeededUnedited
        ? {
            ...item,
            displayOrder: starterRef.displayOrder,
            imageUrl: starterRef.imageUrl,
          }
        : item
    );
  }

  const allItems = Array.from(byId.values());
  const visible = includeDraftAndDisabled
    ? allItems
    : allItems.filter(
        (i) =>
          i.publicationStatus === 'published' &&
          i.enabled === true &&
          !hiddenSet.has(i.itemId) &&
          !deletedSet.has(i.itemId)
      );

  return visible.sort((a, b) => {
    const ordA = a.displayOrder ?? 9999;
    const ordB = b.displayOrder ?? 9999;
    if (ordA !== ordB) return ordA - ordB;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function filterVisibleFreelancingItems(
  items: FreelancingItem[],
  options: {
    enabledCategoryIds?: Set<string>;
    categoryId?: string;
    searchQuery?: string;
    featuredOnly?: boolean;
    availabilityFilter?: 'all' | 'available_only';
    sortBy?: FreelancingSortOption;
  } = {}
): FreelancingItem[] {
  const q = (options.searchQuery || '').trim().toLowerCase();
  const categoryFilter =
    options.categoryId && options.categoryId !== 'all' ? options.categoryId : '';

  const filtered = items.filter((item) => {
    if (item.publicationStatus !== 'published') return false;
    if (item.enabled !== true) return false;
    if (
      options.enabledCategoryIds &&
      options.enabledCategoryIds.size > 0 &&
      !options.enabledCategoryIds.has(item.categoryId)
    ) {
      return false;
    }
    if (categoryFilter && item.categoryId !== categoryFilter) return false;
    if (options.featuredOnly && item.featured !== true) return false;
    if (
      options.availabilityFilter === 'available_only' &&
      item.availabilityStatus === 'unavailable'
    ) {
      return false;
    }
    if (q) {
      const packageLabels = (item.packages || [])
        .map((p) => `${p.label} ${p.durationLabel || ''}`)
        .join(' ');
      const haystack =
        `${item.name} ${item.categoryName} ${item.shortDescription} ${item.description} ${packageLabels}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sortBy = options.sortBy || 'display_order';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'price_asc') {
      return (
        getEffectiveFranchisingItemPrices(a).minResellerPriceBdt -
        getEffectiveFranchisingItemPrices(b).minResellerPriceBdt
      );
    }
    if (sortBy === 'price_desc') {
      return (
        getEffectiveFranchisingItemPrices(b).minResellerPriceBdt -
        getEffectiveFranchisingItemPrices(a).minResellerPriceBdt
      );
    }
    if (sortBy === 'newest') {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    const orderA = Number.isFinite(Number(a.displayOrder)) ? Number(a.displayOrder) : 9999;
    const orderB = Number.isFinite(Number(b.displayOrder)) ? Number(b.displayOrder) : 9999;
    if (orderA !== orderB) return orderA - orderB;
    if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

function encodeRestVal(val: unknown): FirestoreRestValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeRestVal(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = encodeRestVal(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeRestVal(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('timestampValue' in val) return String(val.timestampValue ?? '');
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map((v) => decodeRestVal(v)) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeRestVal(v);
    }
    return out;
  }
  return undefined;
}

function isPermissionDeniedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('permission-denied') ||
    msg.includes('permission_denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('403')
  );
}

async function restWriteDocument(
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  const user = auth.currentUser;
  if (!user) throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি।');
  const token = await getValidIdTokenSafe(user);
  if (!token) throw new Error('অ্যাডমিন টোকেন যাচাই করা যায়নি।');

  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v !== undefined) {
      fields[k] = encodeRestVal(v);
    }
  }

  const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ fields }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Firestore REST write failed (${res.status}): ${errText}`);
    if (res.status === 429) {
      isFirestoreQuotaError(err);
    }
    throw err;
  }

  const json = (await res.json().catch(() => null)) as {
    fields?: Record<string, FirestoreRestValue>;
  } | null;
  if (!json?.fields) return null;
  const decoded: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json.fields)) {
    decoded[k] = decodeRestVal(v);
  }
  return decoded;
}

async function restDeleteDocument(collectionName: string, docId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি।');
  const token = await getValidIdTokenSafe(user);
  if (!token) throw new Error('অ্যাডমিন টোকেন যাচাই করা যায়নি।');

  const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;

  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 404 || res.ok) return;
  const errText = await res.text().catch(() => '');
  const err = new Error(`Firestore REST delete failed (${res.status}): ${errText}`);
  if (res.status === 429) {
    isFirestoreQuotaError(err);
  }
  throw err;
}

async function restReadDocument(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  if (isQuotaCircuitOpen()) return null;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.currentUser) {
    const token = await getValidIdTokenSafe(auth.currentUser).catch(() => null);
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const url = `${FIRESTORE_REST_DOCUMENTS_BASE}/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, { method: 'GET', headers });
  if (res.status === 429) {
    isFirestoreQuotaError(new Error('429 quota exceeded'));
    return null;
  }
  if (res.status === 404 || !res.ok) return null;
  const json = (await res.json()) as { fields?: Record<string, FirestoreRestValue> };
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json.fields || {})) {
    data[k] = decodeRestVal(v);
  }
  return data;
}

async function readExistingFreelancingDocMeta(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  if (isQuotaCircuitOpen()) return null;
  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    if (snap.exists()) {
      return snap.data() as Record<string, unknown>;
    }
    return null;
  } catch (err) {
    if (isFirestoreQuotaError(err)) throw err;
    return await restReadDocument(collectionName, docId);
  }
}

async function writeFreelancingRecordDualSchema(
  collectionName: string,
  docId: string,
  phase2Payload: Record<string, unknown>,
  phase1Payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  try {
    await setDoc(doc(db, collectionName, docId), phase2Payload);
    return phase2Payload;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw err;
    }
    if (isPermissionDeniedError(err)) {
      try {
        await setDoc(doc(db, collectionName, docId), phase1Payload);
        return phase1Payload;
      } catch (errPhase1) {
        if (isFirestoreQuotaError(errPhase1) || isPermissionDeniedError(errPhase1)) {
          throw errPhase1;
        }
        const restCommitted = await restWriteDocument(collectionName, docId, phase1Payload);
        return restCommitted || phase1Payload;
      }
    }
    // Network/WebSocket interruption fallback to REST API
    try {
      const restCommitted = await restWriteDocument(collectionName, docId, phase2Payload);
      return restCommitted || phase2Payload;
    } catch (restErr) {
      if (isPermissionDeniedError(restErr)) {
        const restCommitted = await restWriteDocument(collectionName, docId, phase1Payload);
        return restCommitted || phase1Payload;
      }
      throw restErr;
    }
  }
}

async function deleteFreelancingDocStrict(
  collectionName: string,
  docId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (err) {
    if (isFirestoreQuotaError(err) || isPermissionDeniedError(err)) {
      throw err;
    }
    await restDeleteDocument(collectionName, docId);
  }
}

async function syncStarterRegistryInFirestore(patch: {
  hideItemId?: string;
  showItemId?: string;
  deleteItemId?: string;
  disableCategoryId?: string;
  enableCategoryId?: string;
  deleteCategoryId?: string;
  adminEmail: string;
}): Promise<void> {
  if (!hasSyncedRegistryFromFirestore && !isQuotaCircuitOpen()) {
    const existingReg = await readExistingFreelancingDocMeta(
      FRANCHISING_CATEGORIES_COLLECTION,
      FREELANCING_STARTER_REGISTRY_DOC_ID
    ).catch(() => null);
    if (existingReg) {
      applyRegistryDocFromFirestore(existingReg);
    }
  }

  const next: FreelancingStarterRegistryState = {
    h: [...latestStarterRegistry.h],
    d: [...latestStarterRegistry.d],
    hc: [...latestStarterRegistry.hc],
    dc: [...latestStarterRegistry.dc],
  };

  let changed = false;

  if (patch.hideItemId && STARTER_FREELANCING_ITEM_ID_SET.has(patch.hideItemId)) {
    const id = patch.hideItemId;
    if (next.d.includes(id)) {
      next.d = next.d.filter((x) => x !== id);
      changed = true;
    }
    if (!next.h.includes(id)) {
      next.h.push(id);
      changed = true;
    }
  }
  if (patch.showItemId && STARTER_FREELANCING_ITEM_ID_SET.has(patch.showItemId)) {
    const id = patch.showItemId;
    if (next.h.includes(id) || next.d.includes(id)) {
      next.h = next.h.filter((x) => x !== id);
      next.d = next.d.filter((x) => x !== id);
      changed = true;
    }
  }
  if (patch.deleteItemId && STARTER_FREELANCING_ITEM_ID_SET.has(patch.deleteItemId)) {
    const id = patch.deleteItemId;
    if (next.h.includes(id)) {
      next.h = next.h.filter((x) => x !== id);
      changed = true;
    }
    if (!next.d.includes(id)) {
      next.d.push(id);
      changed = true;
    }
  }
  if (
    patch.disableCategoryId &&
    STARTER_FREELANCING_CATEGORY_ID_SET.has(patch.disableCategoryId)
  ) {
    const id = patch.disableCategoryId;
    if (next.dc.includes(id)) {
      next.dc = next.dc.filter((x) => x !== id);
      changed = true;
    }
    if (!next.hc.includes(id)) {
      next.hc.push(id);
      changed = true;
    }
  }
  if (
    patch.enableCategoryId &&
    STARTER_FREELANCING_CATEGORY_ID_SET.has(patch.enableCategoryId)
  ) {
    const id = patch.enableCategoryId;
    if (next.hc.includes(id) || next.dc.includes(id)) {
      next.hc = next.hc.filter((x) => x !== id);
      next.dc = next.dc.filter((x) => x !== id);
      changed = true;
    }
  }
  if (
    patch.deleteCategoryId &&
    STARTER_FREELANCING_CATEGORY_ID_SET.has(patch.deleteCategoryId)
  ) {
    const id = patch.deleteCategoryId;
    if (next.hc.includes(id)) {
      next.hc = next.hc.filter((x) => x !== id);
      changed = true;
    }
    if (!next.dc.includes(id)) {
      next.dc.push(id);
      changed = true;
    }
  }

  if (!changed) return;

  const nowIso = new Date().toISOString();
  const createdAt = latestRegistryCreatedAt || nowIso;
  const regDocPayload: Record<string, unknown> = {
    categoryId: FREELANCING_STARTER_REGISTRY_DOC_ID,
    nameBn: 'সিস্টেম রেজিস্ট্রি',
    nameEn: 'Starter Visibility Registry',
    slug: 'starter-visibility-registry',
    description: serializeStarterRegistryDescription(next),
    orderIndex: 9999,
    enabled: true,
    createdByEmail: patch.adminEmail.slice(0, 180),
    updatedByEmail: patch.adminEmail.slice(0, 180),
    createdAt,
    updatedAt: nowIso,
  };

  await writeFreelancingRecordDualSchema(
    FRANCHISING_CATEGORIES_COLLECTION,
    FREELANCING_STARTER_REGISTRY_DOC_ID,
    regDocPayload,
    regDocPayload
  );

  latestStarterRegistry = next;
  latestRegistryCreatedAt = createdAt;
  latestRegistryUpdatedAt = nowIso;
  hasSyncedRegistryFromFirestore = true;
  notifyStarterRegistryListeners();
}

export function sanitizeFreelancingDocId(prefix: 'flcitem' | 'flccat', label: string): string {
  const cleanLabel = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${cleanLabel || 'item'}-${Date.now().toString(36)}-${suffix}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '-'
  );
}

// ============================================================================
// REAL-TIME USER WEBSITE SUBSCRIPTIONS (FREELANCING HUB — /services/freelancing)
// ============================================================================

export function subscribeToEnabledFreelancingCategories(
  onData: (categories: FreelancingCategory[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: FreelancingCategory[] = [];
  const compute = () => mergeWithCoreFreelancingCategories(latestDocs, false);
  const emitNow = () => onData(compute());

  emitNow();
  const onRegistryChange = () => emitNow();
  starterRegistryListeners.add(onRegistryChange);

  const unsub = subscribeToSharedEnabledFranchisingCategoriesRaw(
    (rawDocs) => {
      const docs: FreelancingCategory[] = [];
      for (const d of rawDocs) {
        if (d.id === FREELANCING_STARTER_REGISTRY_DOC_ID) {
          applyRegistryDocFromFirestore(d.data);
          continue;
        }
        if (!isFreelancingNamespaceDocId(d.id)) continue;
        docs.push(mapDocToFranchisingCategory(d.id, d.data));
      }
      latestDocs = docs;
      emitNow();
    },
    (error) => {
      emitNow();
      onError?.(error);
    }
  );

  return () => {
    unsub();
    starterRegistryListeners.delete(onRegistryChange);
  };
}

export function subscribeToPublishedFreelancingItems(
  onData: (items: FreelancingItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: FreelancingItem[] = [];
  const compute = () => mergeWithStarterFreelancingItems(latestDocs, false);
  const emitNow = () => onData(compute());

  emitNow();
  const onRegistryChange = () => emitNow();
  starterRegistryListeners.add(onRegistryChange);

  const unsub = subscribeToSharedPublishedFranchisingItemsRaw(
    (rawDocs) => {
      latestDocs = rawDocs
        .filter((d) => isFreelancingNamespaceDocId(d.id))
        .map((d) => mapDocToFranchisingItem(d.id, d.data))
        .filter(
          (i) =>
            isFreelancingNamespaceDocId(i.itemId) ||
            isFreelancingNamespaceDocId(i.categoryId)
        );
      emitNow();
    },
    (error) => {
      emitNow();
      onError?.(error);
    }
  );

  return () => {
    unsub();
    starterRegistryListeners.delete(onRegistryChange);
  };
}

export type FreelancingMyOrdersTab = 'pending' | 'processing' | 'cancelled' | 'completed';

const CLIENT_CUSTOMER_HIDDEN_ORDER_KEYS = new Set([
  'internalAdminNote',
  'internalNote',
  'internalNotes',
  'internalFulfillmentNote',
  'purchasePriceBdt',
  'supplierName',
  'supplierCredentialsNote',
  'supplierCostBdt',
  'wholesalePriceBdt',
  'supplierContact',
  'supplierUrl',
]);

export function resolveFreelancingOrderProductImage(
  order: Pick<FreelancingOrderRecord, 'itemId' | 'imageUrl'>,
  catalogItems?: FreelancingItem[]
): string {
  const direct = typeof order.imageUrl === 'string' ? order.imageUrl.trim() : '';
  if (direct) return direct;
  if (Array.isArray(catalogItems) && catalogItems.length > 0) {
    const matched = catalogItems.find((i) => i.itemId === order.itemId);
    if (matched?.imageUrl?.trim()) return matched.imageUrl.trim();
  }
  const starter = STARTER_FREELANCING_ITEMS.find((i) => i.itemId === order.itemId);
  return starter?.imageUrl?.trim() || '';
}

export function sanitizeFreelancingOrderForCustomer(
  order: FreelancingOrderRecord
): FreelancingOrderRecord {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(order || {})) {
    if (!CLIENT_CUSTOMER_HIDDEN_ORDER_KEYS.has(key) && value !== undefined) {
      clean[key] = value;
    }
  }
  if (Array.isArray(clean.statusHistory)) {
    clean.statusHistory = (clean.statusHistory as Array<Record<string, unknown>>).map((ev) => {
      if (!ev || typeof ev !== 'object') return ev;
      const evClean: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(ev)) {
        if (!CLIENT_CUSTOMER_HIDDEN_ORDER_KEYS.has(k) && v !== undefined) {
          evClean[k] = v;
        }
      }
      return evClean;
    });
  }
  return clean as unknown as FreelancingOrderRecord;
}

export function mapFreelancingStatusToMyOrdersTab(
  status: FreelancingOrderStatus
): FreelancingMyOrdersTab {
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'confirmed' || status === 'processing') return 'processing';
  return 'pending';
}

export function formatFreelancingOrderDateTime(isoString: string | undefined): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12 || 12;
  const hourStr = String(hours).padStart(2, '0');
  return `${year}-${month}-${day} ${hourStr}:${minutes} ${ampm}`;
}

export function subscribeToMyFreelancingOrders(
  ownerUid: string,
  onData: (orders: FreelancingOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!ownerUid) {
    onData([]);
    return () => {};
  }

  return subscribeToSharedUserFranchisingOrdersRaw(
    ownerUid,
    (rawDocs) => {
      const list = rawDocs
        .map((d) => mapDocToFranchisingOrder(d.id, d.data))
        .filter(
          (o) =>
            isFreelancingNamespaceDocId(o.orderId) ||
            isFreelancingNamespaceDocId(o.itemId) ||
            isFreelancingNamespaceDocId(o.categoryId)
        )
        .map((o) =>
          sanitizeFreelancingOrderForCustomer({
            ...o,
            imageUrl: resolveFreelancingOrderProductImage(o),
          })
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onData(list);
    },
    onError
  );
}

// ============================================================================
// REAL-TIME ADMIN PANEL SUBSCRIPTIONS (FREELANCING MANAGEMENT — SHARED STREAMS)
// ============================================================================

export function subscribeToAllFreelancingCategoriesForAdmin(
  onData: (categories: FreelancingCategory[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: FreelancingCategory[] = [];
  const compute = () => mergeWithCoreFreelancingCategories(latestDocs, true);
  const emitNow = () => onData(compute());

  emitNow();
  const onRegistryChange = () => emitNow();
  starterRegistryListeners.add(onRegistryChange);

  const unsub = subscribeToSharedAdminFranchisingCategoriesRaw(
    (rawDocs) => {
      const docs: FreelancingCategory[] = [];
      for (const d of rawDocs) {
        if (d.id === FREELANCING_STARTER_REGISTRY_DOC_ID) {
          applyRegistryDocFromFirestore(d.data);
          continue;
        }
        if (!isFreelancingNamespaceDocId(d.id)) continue;
        knownExistingCategoryIds.add(d.id);
        const mapped = mapDocToFranchisingCategory(d.id, d.data);
        knownCategoryMeta.set(d.id, {
          createdAt: mapped.createdAt,
          createdByEmail: mapped.createdByEmail,
        });
        docs.push(mapped);
      }
      latestDocs = docs;
      emitNow();
    },
    (error) => {
      emitNow();
      onError?.(error);
    }
  );

  return () => {
    unsub();
    starterRegistryListeners.delete(onRegistryChange);
  };
}

export function subscribeToAllFreelancingItemsForAdmin(
  onData: (items: FreelancingItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  let latestDocs: FreelancingItem[] = [];
  const compute = () => mergeWithStarterFreelancingItems(latestDocs, true);
  const emitNow = () => onData(compute());

  emitNow();
  const onRegistryChange = () => emitNow();
  starterRegistryListeners.add(onRegistryChange);

  const unsub = subscribeToSharedAdminFranchisingItemsRaw(
    (rawDocs) => {
      const mappedList: FreelancingItem[] = [];
      for (const d of rawDocs) {
        if (!isFreelancingNamespaceDocId(d.id)) continue;
        const mapped = mapDocToFranchisingItem(d.id, d.data);
        knownItemMeta.set(d.id, {
          createdAt: mapped.createdAt,
          createdByUid: mapped.createdByUid,
          createdByEmail: mapped.createdByEmail,
        });
        if (
          isFreelancingNamespaceDocId(mapped.itemId) ||
          isFreelancingNamespaceDocId(mapped.categoryId)
        ) {
          mappedList.push(mapped);
        }
      }
      latestDocs = mappedList;
      emitNow();
    },
    (error) => {
      emitNow();
      onError?.(error);
    }
  );

  return () => {
    unsub();
    starterRegistryListeners.delete(onRegistryChange);
  };
}

export function subscribeToAllFreelancingOrdersForAdmin(
  onData: (orders: FreelancingOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedAdminFranchisingOrdersRaw(
    (rawDocs) => {
      const list = rawDocs
        .map((d) => mapDocToFranchisingOrder(d.id, d.data))
        .filter(
          (o) =>
            isFreelancingNamespaceDocId(o.orderId) ||
            isFreelancingNamespaceDocId(o.itemId) ||
            isFreelancingNamespaceDocId(o.categoryId)
        )
        .map((o) => ({
          ...o,
          imageUrl: resolveFreelancingOrderProductImage(o),
        }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onData(list);
    },
    onError
  );
}

const freelancingAdminOrdersPageCache = new TtlReadCache<
  CursorPageResult<FreelancingOrderRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 40,
  scope: 'private',
});
const freelancingInternalNotesCache = new TtlReadCache<
  Record<string, FreelancingOrderInternalNoteRecord>
>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 10,
  scope: 'private',
});
const freelancingCoalescer = new RequestCoalescer();

export async function fetchFreelancingOrdersPageForAdmin(params: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
} = {}): Promise<CursorPageResult<FreelancingOrderRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params.pageSize, 50, 10, 100);
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: false };
  }
  const cursorKey = params.cursorDoc ? params.cursorDoc.id : 'first';
  const cacheKey = `admin:freelancingOrders:size=${safePageSize}:cursor=${cursorKey}`;
  if (!params.forceRefresh) {
    const cached = freelancingAdminOrdersPageCache.get(cacheKey);
    if (cached) return { ...cached, fromCache: true };
  }
  if (isQuotaCircuitOpen()) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
  }

  return freelancingCoalescer.coalesce(cacheKey, async () => {
    try {
      const constraints: Array<ReturnType<typeof orderBy> | ReturnType<typeof startAfter> | ReturnType<typeof limit>> = [
        orderBy('createdAt', 'desc'),
      ];
      if (params.cursorDoc) constraints.push(startAfter(params.cursorDoc));
      constraints.push(limit(safePageSize + 1));

      const snap = await getDocs(query(collection(db, FRANCHISING_ORDERS_COLLECTION), ...constraints));
      const { pageDocs, hasMore, nextCursor } = sliceCursorPageDocs(snap.docs, safePageSize);
      const items = pageDocs
        .map((d) => mapDocToFranchisingOrder(d.id, d.data() as Record<string, unknown>))
        .filter(
          (o) =>
            isFreelancingNamespaceDocId(o.orderId) ||
            isFreelancingNamespaceDocId(o.itemId) ||
            isFreelancingNamespaceDocId(o.categoryId)
        )
        .map((o) => ({
          ...o,
          imageUrl: resolveFreelancingOrderProductImage(o),
        }));
      const result: CursorPageResult<FreelancingOrderRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        hasMore,
        nextCursor,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      freelancingAdminOrdersPageCache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
      }
      throw err;
    }
  });
}

const orderInternalNotesSyncListeners = new Set<() => void>();

function normalizeOrderInternalNoteRecord(
  orderId: string,
  raw: Record<string, unknown>
): FreelancingOrderInternalNoteRecord {
  const rawHistory = Array.isArray(raw.notesHistory) ? raw.notesHistory : [];
  const notesHistory: FreelancingOrderInternalNoteEntry[] = rawHistory
    .filter((entry: any) => entry && typeof entry === 'object' && typeof entry.note === 'string')
    .map((entry: any, idx: number) => ({
      noteId: String(entry.noteId || `INOTE-${idx + 1}`),
      note: String(entry.note || ''),
      ...(typeof entry.updatedByUid === 'string' && entry.updatedByUid
        ? { updatedByUid: entry.updatedByUid }
        : {}),
      updatedByEmail: String(entry.updatedByEmail || ''),
      updatedAt: normalizeTimestampToIso(entry.updatedAt),
    }));

  return {
    orderId: typeof raw.orderId === 'string' && raw.orderId ? raw.orderId : orderId,
    internalNote: String(raw.internalNote || ''),
    ...(notesHistory.length > 0 ? { notesHistory } : {}),
    ...(typeof raw.updatedByUid === 'string' && raw.updatedByUid
      ? { updatedByUid: raw.updatedByUid }
      : {}),
    updatedByEmail: String(raw.updatedByEmail || ''),
    updatedAt: normalizeTimestampToIso(raw.updatedAt),
  };
}

export function subscribeToAllFreelancingOrderInternalNotesForAdmin(
  onData: (notesByOrderId: Record<string, FreelancingOrderInternalNoteRecord>) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isCurrentFirebaseUserVerifiedSuperAdmin()) {
    onData({});
    return () => {};
  }
  const cacheKey = 'freelancing:orderInternalNotes:admin';
  const getInitial = () => freelancingInternalNotesCache.get(cacheKey) ?? {};

  const fetchFromServerCoalesced = async (): Promise<
    Record<string, FreelancingOrderInternalNoteRecord>
  > => {
    if (isQuotaCircuitOpen() || !isCurrentFirebaseUserVerifiedSuperAdmin()) {
      return getInitial();
    }
    return freelancingCoalescer.coalesce('admin:freelancingOrderInternalNotes:http', async () => {
      if (isQuotaCircuitOpen() || !isCurrentFirebaseUserVerifiedSuperAdmin()) return getInitial();
      const user = auth.currentUser;
      if (!user) return {};
      try {
        const token = await getValidIdTokenSafe(user);
        if (!token) return {};
        const res = await fetch('/api/admin/freelancing/orders/internal-notes', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 429) {
          isFirestoreQuotaError(new Error('429 quota exceeded'));
          return getInitial();
        }
        if (!res.ok) return {};
        const json = (await res.json()) as {
          ok?: boolean;
          notesByOrderId?: Record<string, Record<string, unknown>>;
        };
        if (json.ok && json.notesByOrderId) {
          const map: Record<string, FreelancingOrderInternalNoteRecord> = {};
          for (const [orderId, raw] of Object.entries(json.notesByOrderId)) {
            if (!orderId) continue;
            map[orderId] = normalizeOrderInternalNoteRecord(orderId, raw);
          }
          freelancingInternalNotesCache.set(cacheKey, map);
          return map;
        }
      } catch {
        // Ignore transient fetch errors
      }
      return {};
    });
  };

  if (isQuotaCircuitOpen()) {
    onData(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<Record<string, FreelancingOrderInternalNoteRecord>>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }

      const onRefresh = () => {
        freelancingInternalNotesCache.invalidate(cacheKey);
        if (isQuotaCircuitOpen()) return;
        void fetchFromServerCoalesced().then((fresh) => {
          if (Object.keys(fresh).length > 0) emit(fresh);
        });
      };
      orderInternalNotesSyncListeners.add(onRefresh);

      const unsub = onSnapshot(
        collection(db, FRANCHISING_ORDER_INTERNAL_NOTES_COLLECTION),
        (snapshot) => {
          const map: Record<string, FreelancingOrderInternalNoteRecord> = {};
          for (const d of snapshot.docs) {
            map[d.id] = normalizeOrderInternalNoteRecord(
              d.id,
              d.data() as Record<string, unknown>
            );
          }
          freelancingInternalNotesCache.set(cacheKey, map);
          emit(map);
        },
        (error) => {
          if (isFirestoreQuotaError(error) || isQuotaCircuitOpen()) {
            emit(getInitial());
            emitError(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          void fetchFromServerCoalesced().then((fallback) => {
            if (Object.keys(fallback).length > 0) emit(fallback);
          });
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );

      return () => {
        unsub();
        orderInternalNotesSyncListeners.delete(onRefresh);
      };
    },
  });
}

export async function adminSaveFreelancingOrderInternalNote(params: {
  orderId: string;
  internalNote: string;
}): Promise<FreelancingOrderInternalNoteRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const idToken = await getValidIdTokenSafe(user);
  if (!idToken) {
    throw new Error('অ্যাডমিন টোকেন যাচাই করা যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const res = await fetch('/api/admin/freelancing/orders/internal-notes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    noteRecord?: Record<string, unknown>;
    messageBn?: string;
  };
  if (!res.ok || !data.ok || !data.noteRecord) {
    throw new Error(data.messageBn || 'অভ্যন্তরীণ অ্যাডমিন নোট সংরক্ষণ করা যায়নি।');
  }
  orderInternalNotesSyncListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore
    }
  });
  return normalizeOrderInternalNoteRecord(params.orderId, data.noteRecord);
}

export function subscribeToAllFreelancingPrivateSecretsForAdmin(
  onData: (secretsByItemId: Record<string, FreelancingPrivateSecret>) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedAdminFranchisingPrivateSecretsRaw(
    (rawMap) => {
      const map: Record<string, FreelancingPrivateSecret> = {};
      for (const [docId, data] of Object.entries(rawMap)) {
        if (!isFreelancingNamespaceDocId(docId)) continue;
        map[docId] = {
          itemId: docId,
          purchasePriceBdt: Math.max(0, Number(data.purchasePriceBdt || 0)),
          ...(typeof data.supplierName === 'string' && data.supplierName
            ? { supplierName: data.supplierName }
            : {}),
          ...(typeof data.supplierCredentialsNote === 'string' && data.supplierCredentialsNote
            ? { supplierCredentialsNote: data.supplierCredentialsNote }
            : {}),
          ...(typeof data.internalFulfillmentNote === 'string' && data.internalFulfillmentNote
            ? { internalFulfillmentNote: data.internalFulfillmentNote }
            : {}),
          ...(typeof data.updatedByEmail === 'string' && data.updatedByEmail
            ? { updatedByEmail: data.updatedByEmail }
            : {}),
          updatedAt: normalizeTimestampToIso(data.updatedAt),
        };
      }
      onData(map);
    },
    onError
  );
}

// ============================================================================
// ADMIN MUTATIONS FOR FREELANCING HUB (STRICT FIRESTORE PERSISTENCE — NO FAKE FALLBACK)
// ============================================================================

export async function adminSaveFreelancingCategory(input: {
  categoryId?: string;
  nameBn: string;
  nameEn: string;
  slug?: string;
  description: string;
  orderIndex: number;
  enabled: boolean;
  banner?: FreelancingCategoryBanner | null;
}): Promise<FreelancingCategory> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const cleanNameBn = input.nameBn.trim().slice(0, 120);
  const cleanNameEn = input.nameEn.trim().slice(0, 120);
  if (!cleanNameBn || !cleanNameEn) {
    throw new Error('ক্যাটাগরির বাংলা ও ইংরেজি উভয় নাম প্রদান করুন।');
  }

  const nowIso = new Date().toISOString();
  const isNew = !input.categoryId;
  const rawCategoryId = input.categoryId
    ? input.categoryId.trim()
    : sanitizeFreelancingDocId('flccat', cleanNameEn);
  const categoryId = isFreelancingNamespaceDocId(rawCategoryId)
    ? rawCategoryId
    : `flccat-${rawCategoryId}`;
  const slug = sanitizeFranchisingSlug(input.slug || cleanNameEn);
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);

  let existingCreatedAt = nowIso;
  let existingCreatedByEmail = adminEmail;
  if (!isNew) {
    const cachedMeta = knownCategoryMeta.get(categoryId);
    if (cachedMeta) {
      existingCreatedAt = cachedMeta.createdAt || nowIso;
      if (cachedMeta.createdByEmail) existingCreatedByEmail = cachedMeta.createdByEmail;
    } else {
      const existingDoc = await readExistingFreelancingDocMeta(
        FRANCHISING_CATEGORIES_COLLECTION,
        categoryId
      ).catch(() => null);
      if (existingDoc) {
        existingCreatedAt = normalizeTimestampToIso(existingDoc.createdAt);
        if (typeof existingDoc.createdByEmail === 'string' && existingDoc.createdByEmail) {
          existingCreatedByEmail = existingDoc.createdByEmail;
        }
      }
    }
  }

  const payload: FreelancingCategory = {
    categoryId,
    nameBn: cleanNameBn,
    nameEn: cleanNameEn,
    slug,
    description: decodeFranchisingCategoryBannerFromDescription(input.description)
      .cleanDescription.trim()
      .slice(0, 1000),
    orderIndex: Math.max(0, Math.min(10000, Math.round(Number(input.orderIndex || 0)))),
    enabled: Boolean(input.enabled),
    ...(input.banner ? { banner: input.banner } : {}),
    createdByEmail: existingCreatedByEmail,
    updatedByEmail: adminEmail,
    createdAt: existingCreatedAt,
    updatedAt: nowIso,
  };

  const phase1Payload = buildPhase1CompatibleFranchisingCategoryRecord(payload);

  try {
    const committed = await writeFreelancingRecordDualSchema(
      FRANCHISING_CATEGORIES_COLLECTION,
      categoryId,
      payload as unknown as Record<string, unknown>,
      phase1Payload
    );

    const savedCategory = mapDocToFranchisingCategory(categoryId, committed);
    knownExistingCategoryIds.add(categoryId);
    knownCategoryMeta.set(categoryId, {
      createdAt: savedCategory.createdAt,
      createdByEmail: savedCategory.createdByEmail,
    });

    if (STARTER_FREELANCING_CATEGORY_ID_SET.has(categoryId)) {
      await syncStarterRegistryInFirestore({
        ...(savedCategory.enabled
          ? { enableCategoryId: categoryId }
          : { disableCategoryId: categoryId }),
        adminEmail,
      });
    }

    await recordAdminAuditLog({
      actionType: isNew ? 'freelancing_category_created' : 'freelancing_category_updated',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: categoryId,
      summaryBn: `ফ্রিল্যান্সিং হাব ক্যাটাগরি "${cleanNameBn} (${cleanNameEn})" ${
        isNew ? 'তৈরি' : 'আপডেট'
      } করা হয়েছে।`,
      details: { categoryId, enabled: payload.enabled, orderIndex: payload.orderIndex },
    }).catch(() => {});

    return savedCategory;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় ক্যাটাগরি ডেটাবেসে সংরক্ষণ করা যায়নি। কিছুক্ষণ পর বা কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।'
      );
    }
    return handleFirestoreError(
      err,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${categoryId}`
    );
  }
}

export async function adminSaveFreelancingCategoryBanner(
  category: FreelancingCategory,
  input: {
    enabled: boolean;
    imageUrl: string;
    titleBn?: string;
    titleEn?: string;
    subtitleBn?: string;
    ctaLabelBn?: string;
    actionType?: FreelancingCategoryBannerActionType;
    actionTarget?: string;
    openInNewTab?: boolean;
  }
): Promise<FreelancingCategoryBanner> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const imageUrl = input.imageUrl.trim().slice(0, 900000);
  if (!imageUrl) {
    throw new Error('ক্যাটাগরি ব্যানারের ছবি আপলোড বা ইমেজ URL প্রদান করুন।');
  }

  const actionType: FreelancingCategoryBannerActionType = input.actionType || 'none';
  const actionTarget = (input.actionTarget || '').trim().slice(0, 500);
  if (!isSafeBannerDestinationUrl(actionType, actionTarget)) {
    throw new Error('ব্যানারের ক্লিক লিংক বা গন্তব্য সঠিক ফরম্যাটে নেই।');
  }

  const nowIso = new Date().toISOString();
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  const banner: FreelancingCategoryBanner = {
    enabled: Boolean(input.enabled),
    imageUrl,
    ...(input.titleBn?.trim() ? { titleBn: input.titleBn.trim().slice(0, 160) } : {}),
    ...(input.titleEn?.trim() ? { titleEn: input.titleEn.trim().slice(0, 160) } : {}),
    ...(input.subtitleBn?.trim() ? { subtitleBn: input.subtitleBn.trim().slice(0, 300) } : {}),
    ...(input.ctaLabelBn?.trim() ? { ctaLabelBn: input.ctaLabelBn.trim().slice(0, 60) } : {}),
    actionType,
    ...(actionTarget ? { actionTarget } : {}),
    openInNewTab: Boolean(input.openInNewTab),
    updatedByEmail: adminEmail,
    updatedAt: nowIso,
  };

  await adminSaveFreelancingCategory({
    categoryId: category.categoryId,
    nameBn: category.nameBn,
    nameEn: category.nameEn,
    slug: category.slug,
    description: category.description,
    orderIndex: category.orderIndex,
    enabled: category.enabled,
    banner,
  });

  return banner;
}

export async function adminToggleFreelancingCategoryBannerEnabled(
  category: FreelancingCategory,
  nextEnabled: boolean
): Promise<void> {
  if (!category.banner?.imageUrl) {
    throw new Error('এই ক্যাটাগরিতে এখনো কোনো ব্যানার সেট করা নেই।');
  }
  await adminSaveFreelancingCategoryBanner(category, {
    ...category.banner,
    enabled: nextEnabled,
  });
}

export async function adminDeleteFreelancingCategoryBanner(
  category: FreelancingCategory
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const nowIso = new Date().toISOString();
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  try {
    try {
      await updateDoc(doc(db, FRANCHISING_CATEGORIES_COLLECTION, category.categoryId), {
        banner: deleteField(),
        description: decodeFranchisingCategoryBannerFromDescription(category.description)
          .cleanDescription,
        updatedByEmail: adminEmail,
        updatedAt: nowIso,
      });
    } catch (updateErr) {
      if (isFirestoreQuotaError(updateErr)) throw updateErr;
      await adminSaveFreelancingCategory({
        categoryId: category.categoryId,
        nameBn: category.nameBn,
        nameEn: category.nameEn,
        slug: category.slug,
        description: category.description,
        orderIndex: category.orderIndex,
        enabled: category.enabled,
        banner: null,
      });
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় ব্যানার পরিবর্তন সংরক্ষণ করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।'
      );
    }
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${category.categoryId}`
    );
  }
}

export async function adminToggleFreelancingCategoryEnabled(
  category: FreelancingCategory,
  nextEnabled: boolean
): Promise<void> {
  await adminSaveFreelancingCategory({
    categoryId: category.categoryId,
    nameBn: category.nameBn,
    nameEn: category.nameEn,
    slug: category.slug,
    description: category.description,
    orderIndex: category.orderIndex,
    enabled: nextEnabled,
    banner: category.banner,
  });
}

export async function adminDeleteFreelancingCategory(
  category: FreelancingCategory
): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  try {
    await deleteFreelancingDocStrict(FRANCHISING_CATEGORIES_COLLECTION, category.categoryId);
    knownExistingCategoryIds.delete(category.categoryId);
    knownCategoryMeta.delete(category.categoryId);

    if (STARTER_FREELANCING_CATEGORY_ID_SET.has(category.categoryId)) {
      await syncStarterRegistryInFirestore({
        deleteCategoryId: category.categoryId,
        adminEmail,
      });
    }

    await recordAdminAuditLog({
      actionType: 'freelancing_category_deleted',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: category.categoryId,
      summaryBn: `ফ্রিল্যান্সিং হাব ক্যাটাগরি "${category.nameBn}" ডিলিট করা হয়েছে।`,
    }).catch(() => {});
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় ক্যাটাগরি ডিলিট করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।'
      );
    }
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${category.categoryId}`
    );
  }
}

function sanitizePackageInputs(
  packages: FreelancingPackageOption[] | undefined
): FreelancingPackageOption[] | undefined {
  if (!Array.isArray(packages) || packages.length === 0) return undefined;
  const cleaned: FreelancingPackageOption[] = [];
  for (let i = 0; i < Math.min(20, packages.length); i++) {
    const pkg = packages[i];
    const label = String(pkg.label || '').trim().slice(0, 120);
    const resellerPriceBdt = Number(pkg.resellerPriceBdt || 0);
    if (!label || !Number.isFinite(resellerPriceBdt) || resellerPriceBdt <= 0) continue;
    const regularPriceBdt = Number(pkg.regularPriceBdt ?? 0);
    const sellingPriceBdt = Number(pkg.sellingPriceBdt ?? regularPriceBdt);
    const cleanId =
      String(pkg.packageId || '')
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .slice(0, 64) || `pkg-${i + 1}`;
    cleaned.push({
      packageId: cleanId,
      label,
      ...(pkg.durationLabel?.trim()
        ? { durationLabel: pkg.durationLabel.trim().slice(0, 60) }
        : {}),
      regularPriceBdt:
        Number.isFinite(regularPriceBdt) && regularPriceBdt >= 0
          ? Math.round(regularPriceBdt * 100) / 100
          : 0,
      sellingPriceBdt:
        Number.isFinite(sellingPriceBdt) && sellingPriceBdt >= 0
          ? Math.round(sellingPriceBdt * 100) / 100
          : 0,
      resellerPriceBdt: Math.round(resellerPriceBdt * 100) / 100,
      enabled: pkg.enabled !== false,
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

const activeFreelancingItemLocks = new Set<string>();

export async function adminSaveFreelancingItem(input: {
  itemId?: string;
  categoryId: string;
  categoryName: string;
  name: string;
  shortDescription: string;
  description: string;
  imageUrl: string;
  galleryUrls?: string[];
  packages?: FreelancingPackageOption[];
  sellingPriceBdt?: number;
  regularPriceBdt: number;
  resellerPriceBdt: number;
  availabilityStatus: FreelancingItemAvailability;
  enabled: boolean;
  publicationStatus: FreelancingPublicationStatus;
  displayOrder?: number;
  featured?: boolean;
  deliveryNote?: string;
  fulfillmentInstructions?: string;
}): Promise<FreelancingItem> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const rawCatId = input.categoryId.trim();
  if (!rawCatId) {
    throw new Error('অনুগ্রহ করে প্রোডাক্ট বা সার্ভিসের ক্যাটাগরি নির্বাচন করুন।');
  }
  const cleanCategoryId = isFreelancingNamespaceDocId(rawCatId)
    ? rawCatId
    : `flccat-${rawCatId}`;

  const cleanName = input.name.trim().slice(0, 240);
  const cleanDescription = decodeFranchisingItemMetaFromDescription(input.description)
    .cleanDescription.trim()
    .slice(0, 7500);
  if (cleanName.length < 2) {
    throw new Error('প্রোডাক্ট বা সার্ভিসের নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
  }
  if (!cleanDescription) {
    throw new Error('প্রোডাক্ট বা সার্ভিসের বিস্তারিত বিবরণ লিখুন।');
  }

  const regularPriceBdt = Math.max(0, Number(input.regularPriceBdt || 0));
  const sellingPriceBdt = Math.max(
    0,
    Number(input.sellingPriceBdt !== undefined ? input.sellingPriceBdt : regularPriceBdt)
  );
  const resellerPriceBdt = Number(input.resellerPriceBdt || sellingPriceBdt || regularPriceBdt || 0);
  if (!Number.isFinite(resellerPriceBdt) || resellerPriceBdt <= 0) {
    throw new Error('মূল্য ০ টাকার চেয়ে বেশি হতে হবে।');
  }

  const lockKey = input.itemId || `${cleanCategoryId}:${cleanName.toLowerCase()}`;
  if (activeFreelancingItemLocks.has(lockKey)) {
    throw new Error('এই প্রোডাক্ট/সার্ভিসটি ইতিমধ্যে সংরক্ষণ হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন।');
  }
  activeFreelancingItemLocks.add(lockKey);

  try {
    const coreCat = STARTER_FREELANCING_CATEGORIES.find((c) => c.categoryId === cleanCategoryId);
    if (coreCat && !knownExistingCategoryIds.has(cleanCategoryId)) {
      const existingCat = await readExistingFreelancingDocMeta(
        FRANCHISING_CATEGORIES_COLLECTION,
        cleanCategoryId
      );
      if (!existingCat) {
        await adminSaveFreelancingCategory({
          categoryId: coreCat.categoryId,
          nameBn: coreCat.nameBn,
          nameEn: coreCat.nameEn,
          slug: coreCat.slug,
          description: coreCat.description,
          orderIndex: coreCat.orderIndex,
          enabled: true,
          banner: coreCat.banner,
        });
      } else {
        knownExistingCategoryIds.add(cleanCategoryId);
      }
    }

    const cleanGallery = Array.isArray(input.galleryUrls)
      ? input.galleryUrls.map((u) => u.trim().slice(0, 900000)).filter(Boolean).slice(0, 6)
      : [];
    const cleanPackages = sanitizePackageInputs(input.packages);
    const displayOrder = Math.max(
      0,
      Math.min(100000, Math.round(Number(input.displayOrder ?? 100)))
    );

    const nowIso = new Date().toISOString();
    const isNew = !input.itemId;
    const rawItemId = input.itemId
      ? input.itemId.trim()
      : sanitizeFreelancingDocId('flcitem', cleanName);
    const itemId = isFreelancingNamespaceDocId(rawItemId) ? rawItemId : `flcitem-${rawItemId}`;
    const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);

    let existingCreatedAt = nowIso;
    let existingCreatedByUid = user.uid;
    let existingCreatedByEmail = adminEmail;
    if (!isNew) {
      const cachedMeta = knownItemMeta.get(itemId);
      if (cachedMeta) {
        existingCreatedAt = cachedMeta.createdAt || nowIso;
        if (cachedMeta.createdByUid) existingCreatedByUid = cachedMeta.createdByUid;
        if (cachedMeta.createdByEmail) existingCreatedByEmail = cachedMeta.createdByEmail;
      } else {
        const existingDoc = await readExistingFreelancingDocMeta(
          FRANCHISING_ITEMS_COLLECTION,
          itemId
        ).catch(() => null);
        if (existingDoc) {
          existingCreatedAt = normalizeTimestampToIso(existingDoc.createdAt);
          if (typeof existingDoc.createdByUid === 'string' && existingDoc.createdByUid) {
            existingCreatedByUid = existingDoc.createdByUid;
          }
          if (typeof existingDoc.createdByEmail === 'string' && existingDoc.createdByEmail) {
            existingCreatedByEmail = existingDoc.createdByEmail;
          }
        }
      }
    }

    const resolvedCategoryName =
      input.categoryName.trim().slice(0, 160) ||
      (coreCat ? `${coreCat.nameBn} (${coreCat.nameEn})` : 'Digital Products');

    const payload: FreelancingItem = {
      itemId,
      categoryId: cleanCategoryId,
      categoryName: resolvedCategoryName,
      name: cleanName,
      shortDescription: input.shortDescription.trim().slice(0, 500),
      description: cleanDescription,
      imageUrl: input.imageUrl.trim().slice(0, 900000),
      ...(cleanGallery.length > 0 ? { galleryUrls: cleanGallery } : {}),
      ...(cleanPackages ? { packages: cleanPackages } : {}),
      sellingPriceBdt,
      regularPriceBdt,
      resellerPriceBdt,
      availabilityStatus: input.availabilityStatus,
      enabled: Boolean(input.enabled),
      publicationStatus: input.publicationStatus,
      displayOrder,
      featured: Boolean(input.featured),
      deliveryNote: (input.deliveryNote || '').trim().slice(0, 1000),
      fulfillmentInstructions: (input.fulfillmentInstructions || '').trim().slice(0, 1500),
      createdByUid: existingCreatedByUid,
      createdByEmail: existingCreatedByEmail,
      updatedByEmail: adminEmail,
      createdAt: existingCreatedAt,
      updatedAt: nowIso,
    };

    const phase1Payload = buildPhase1CompatibleFranchisingItemRecord(payload);

    const committed = await writeFreelancingRecordDualSchema(
      FRANCHISING_ITEMS_COLLECTION,
      itemId,
      payload as unknown as Record<string, unknown>,
      phase1Payload
    );

    const savedItem = mapDocToFranchisingItem(itemId, committed);
    knownItemMeta.set(itemId, {
      createdAt: savedItem.createdAt,
      createdByUid: savedItem.createdByUid,
      createdByEmail: savedItem.createdByEmail,
    });

    if (STARTER_FREELANCING_ITEM_ID_SET.has(itemId)) {
      const isVisible = savedItem.publicationStatus === 'published' && savedItem.enabled === true;
      await syncStarterRegistryInFirestore({
        ...(isVisible ? { showItemId: itemId } : { hideItemId: itemId }),
        adminEmail,
      });
    }

    await recordAdminAuditLog({
      actionType: isNew ? 'freelancing_item_created' : 'freelancing_item_updated',
      targetCollection: FRANCHISING_ITEMS_COLLECTION,
      targetId: itemId,
      summaryBn: `ফ্রিল্যান্সিং হাব আইটেম "${cleanName}" ${
        isNew ? 'যোগ' : 'আপডেট'
      } করা হয়েছে (৳${resellerPriceBdt})।`,
      details: {
        itemId,
        categoryId: payload.categoryId,
        publicationStatus: payload.publicationStatus,
        enabled: payload.enabled,
        availabilityStatus: payload.availabilityStatus,
        featured: payload.featured,
        packagesCount: cleanPackages?.length || 0,
      },
    }).catch(() => {});

    return savedItem;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় প্রোডাক্ট/সার্ভিসটি সংরক্ষণ করা যায়নি। কোটা রিসেট হওয়ার পর বা কিছুক্ষণ পর পুনরায় চেষ্টা করুন।'
      );
    }
    return handleFirestoreError(
      err,
      !input.itemId ? OperationType.CREATE : OperationType.UPDATE,
      `${FRANCHISING_ITEMS_COLLECTION}/${input.itemId || 'new'}`
    );
  } finally {
    activeFreelancingItemLocks.delete(lockKey);
  }
}

export async function adminSaveFreelancingPrivateSecret(input: {
  itemId: string;
  purchasePriceBdt: number;
  supplierName?: string;
  supplierCredentialsNote?: string;
  internalFulfillmentNote?: string;
}): Promise<FreelancingPrivateSecret> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const purchasePriceBdt = Math.max(0, Number(input.purchasePriceBdt || 0));
  const nowIso = new Date().toISOString();
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  const payload: FreelancingPrivateSecret = {
    itemId: input.itemId.trim(),
    purchasePriceBdt: Math.round(purchasePriceBdt * 100) / 100,
    supplierName: (input.supplierName || '').trim().slice(0, 200),
    supplierCredentialsNote: (input.supplierCredentialsNote || '').trim().slice(0, 4000),
    internalFulfillmentNote: (input.internalFulfillmentNote || '').trim().slice(0, 2000),
    updatedByEmail: adminEmail,
    updatedAt: nowIso,
  };

  let firestoreSaved = false;
  try {
    await setDoc(doc(db, FRANCHISING_PRIVATE_SECRETS_COLLECTION, payload.itemId), payload, {
      merge: true,
    });
    firestoreSaved = true;
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় প্রাইভেট সাপ্লায়ার তথ্য সংরক্ষণ করা যায়নি।'
      );
    }
    // Fall back to server endpoint when Phase 1 Firestore rules reject franchisingPrivateSecrets
  }

  try {
    const token = await getValidIdTokenSafe(user);
    if (token) {
      await fetch('/api/admin/franchising/private-secrets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
    }
  } catch {
    if (!firestoreSaved) {
      throw new Error('প্রাইভেট সাপ্লায়ার তথ্য সংরক্ষণ করা যায়নি।');
    }
  }

  secretsSyncListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore
    }
  });
  return payload;
}

async function applyQuickPatchToFreelancingItem(
  item: FreelancingItem,
  patch: Partial<FreelancingItem>
): Promise<FreelancingItem> {
  return await adminSaveFreelancingItem({
    itemId: item.itemId,
    categoryId: patch.categoryId ?? item.categoryId,
    categoryName: patch.categoryName ?? item.categoryName,
    name: patch.name ?? item.name,
    shortDescription: patch.shortDescription ?? item.shortDescription,
    description: patch.description ?? item.description,
    imageUrl: patch.imageUrl ?? item.imageUrl,
    galleryUrls: patch.galleryUrls ?? item.galleryUrls,
    packages: patch.packages ?? item.packages,
    sellingPriceBdt: patch.sellingPriceBdt ?? item.sellingPriceBdt ?? item.regularPriceBdt,
    regularPriceBdt: patch.regularPriceBdt ?? item.regularPriceBdt,
    resellerPriceBdt: patch.resellerPriceBdt ?? item.resellerPriceBdt,
    availabilityStatus: patch.availabilityStatus ?? item.availabilityStatus,
    enabled: patch.enabled ?? item.enabled,
    publicationStatus: patch.publicationStatus ?? item.publicationStatus,
    displayOrder: patch.displayOrder ?? item.displayOrder ?? 0,
    featured: patch.featured ?? item.featured ?? false,
    deliveryNote: patch.deliveryNote ?? item.deliveryNote ?? '',
    fulfillmentInstructions: patch.fulfillmentInstructions ?? item.fulfillmentInstructions ?? '',
  });
}

export async function adminToggleFreelancingItemPublication(
  item: FreelancingItem,
  nextStatus: FreelancingPublicationStatus
): Promise<void> {
  await applyQuickPatchToFreelancingItem(item, { publicationStatus: nextStatus });
}

export async function adminToggleFreelancingItemFeatured(
  item: FreelancingItem,
  nextFeatured: boolean
): Promise<void> {
  await applyQuickPatchToFreelancingItem(item, { featured: nextFeatured });
}

export async function adminUpdateFreelancingItemDisplayOrder(
  item: FreelancingItem,
  nextDisplayOrder: number
): Promise<void> {
  const safeOrder = Math.max(0, Math.min(100000, Math.round(Number(nextDisplayOrder || 0))));
  await applyQuickPatchToFreelancingItem(item, { displayOrder: safeOrder });
}

export async function adminToggleFreelancingItemEnabled(
  item: FreelancingItem,
  nextEnabled: boolean
): Promise<void> {
  await applyQuickPatchToFreelancingItem(item, { enabled: nextEnabled });
}

export async function adminUpdateFreelancingItemAvailability(
  item: FreelancingItem,
  availabilityStatus: FreelancingItemAvailability
): Promise<void> {
  await applyQuickPatchToFreelancingItem(item, { availabilityStatus });
}

export async function adminDeleteFreelancingItem(item: FreelancingItem): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  try {
    await deleteFreelancingDocStrict(FRANCHISING_ITEMS_COLLECTION, item.itemId);
    knownItemMeta.delete(item.itemId);

    try {
      await deleteFreelancingDocStrict(FRANCHISING_PRIVATE_SECRETS_COLLECTION, item.itemId);
    } catch (secretErr) {
      if (isFirestoreQuotaError(secretErr)) throw secretErr;
    }

    if (STARTER_FREELANCING_ITEM_ID_SET.has(item.itemId)) {
      await syncStarterRegistryInFirestore({
        deleteItemId: item.itemId,
        adminEmail,
      });
    }

    await recordAdminAuditLog({
      actionType: 'freelancing_item_deleted',
      targetCollection: FRANCHISING_ITEMS_COLLECTION,
      targetId: item.itemId,
      summaryBn: `ফ্রিল্যান্সিং হাব আইটেম "${item.name}" ডিলিট করা হয়েছে।`,
    }).catch(() => {});
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় আইটেম ডিলিট করা যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।'
      );
    }
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${FRANCHISING_ITEMS_COLLECTION}/${item.itemId}`
    );
  }
}

export function createFreelancingIdempotencyKey(): string {
  return `FLCID-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
}

export async function submitFreelancingOrder(params: {
  itemId: string;
  packageId?: string;
  paymentMethod?: FreelancingOrderPaymentMethod;
  customerName: string;
  customerPhone: string;
  targetUrlOrAccount: string;
  customerNotes: string;
  paymentReference: string;
  quantity: number;
  idempotencyKey?: string;
}): Promise<FreelancingOrderRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অর্ডার করতে অনুগ্রহ করে আগে আপনার অ্যাকাউন্টে লগইন করুন।');
  }
  const idToken = await getValidIdTokenSafe(user);
  if (!idToken) {
    throw new Error('আপনার লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const res = await fetch('/api/freelancing/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      ...params,
      idempotencyKey: params.idempotencyKey || createFreelancingIdempotencyKey(),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    order?: FreelancingOrderRecord;
    messageBn?: string;
  };

  if (!res.ok || !data.ok || !data.order) {
    throw new Error(
      data.messageBn || 'ফ্রিল্যান্সিং হাব অর্ডার সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
    );
  }

  return data.order;
}

export async function adminUpdateFreelancingOrderStatus(params: {
  orderId: string;
  status: FreelancingOrderStatus | 'refund';
  adminNote: string;
  customerUpdateNote?: string;
  internalAdminNote?: string;
  reason?: string;
  fulfillmentVerified?: boolean;
  fulfillmentReference?: string;
}): Promise<{
  status: FreelancingOrderStatus;
  adminNote: string;
  customerUpdateNote?: string;
  cancelReason?: string;
  fulfillmentVerified?: boolean;
  fulfillmentReference?: string;
  paymentStatus?: FreelancingOrderRecord['paymentStatus'];
  statusHistory?: FreelancingOrderRecord['statusHistory'];
  internalNoteRecord?: FreelancingOrderInternalNoteRecord;
  deduplicated?: boolean;
  messageBn?: string;
  updatedAt: string;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const idToken = await getValidIdTokenSafe(user);
  if (!idToken) {
    throw new Error('অ্যাডমিন টোকেন যাচাই করা যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const res = await fetch('/api/admin/freelancing/orders/status', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    deduplicated?: boolean;
    status?: FreelancingOrderStatus;
    adminNote?: string;
    customerUpdateNote?: string;
    cancelReason?: string;
    fulfillmentVerified?: boolean;
    fulfillmentReference?: string;
    paymentStatus?: FreelancingOrderRecord['paymentStatus'];
    statusHistory?: FreelancingOrderRecord['statusHistory'];
    internalNoteRecord?: Record<string, unknown>;
    updatedAt?: string;
    errorCode?: string;
    detail?: string;
    messageBn?: string;
  };

  if (!res.ok || !data.ok) {
    console.error('[adminUpdateFreelancingOrderStatus] Status update failed:', {
      orderId: params.orderId,
      requestedStatus: params.status,
      httpStatus: res.status,
      errorCode: data.errorCode,
      detail: data.detail,
      messageBn: data.messageBn,
    });
    throw new Error(data.messageBn || 'অর্ডার স্ট্যাটাস আপডেট করতে ব্যর্থ হয়েছে।');
  }

  if (data.internalNoteRecord || params.internalAdminNote) {
    orderInternalNotesSyncListeners.forEach((cb) => {
      try {
        cb();
      } catch {
        // Ignore
      }
    });
  }

  return {
    status: data.status || (params.status === 'refund' ? 'cancelled' : params.status),
    adminNote: data.adminNote ?? params.adminNote,
    customerUpdateNote: data.customerUpdateNote,
    cancelReason: data.cancelReason,
    fulfillmentVerified: data.fulfillmentVerified,
    fulfillmentReference: data.fulfillmentReference,
    paymentStatus: data.paymentStatus,
    statusHistory: Array.isArray(data.statusHistory) ? data.statusHistory : undefined,
    internalNoteRecord: data.internalNoteRecord
      ? normalizeOrderInternalNoteRecord(params.orderId, data.internalNoteRecord)
      : undefined,
    deduplicated: data.deduplicated,
    messageBn: data.messageBn,
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

export async function adminSeedStarterFreelancingCatalog(): Promise<{
  categoriesCreated: number;
  itemsCreated: number;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  let categoriesCreated = 0;
  let itemsCreated = 0;

  try {
    const existingCatsSnap = await getDocs(collection(db, FRANCHISING_CATEGORIES_COLLECTION));
    const existingCatIds = new Set(existingCatsSnap.docs.map((d) => d.id));
    for (const d of existingCatsSnap.docs) {
      if (d.id === FREELANCING_STARTER_REGISTRY_DOC_ID) {
        applyRegistryDocFromFirestore(d.data() as Record<string, unknown>);
      } else if (isFreelancingNamespaceDocId(d.id)) {
        knownExistingCategoryIds.add(d.id);
      }
    }

    for (const cat of STARTER_FREELANCING_CATEGORIES) {
      if (existingCatIds.has(cat.categoryId)) continue;
      if (latestStarterRegistry.dc.includes(cat.categoryId)) continue;
      await adminSaveFreelancingCategory({
        categoryId: cat.categoryId,
        nameBn: cat.nameBn,
        nameEn: cat.nameEn,
        slug: cat.slug,
        description: cat.description,
        orderIndex: cat.orderIndex,
        enabled: true,
        banner: cat.banner,
      });
      categoriesCreated++;
    }

    const existingItemsSnap = await getDocs(collection(db, FRANCHISING_ITEMS_COLLECTION));
    const existingItemIds = new Set(existingItemsSnap.docs.map((d) => d.id));

    for (const item of STARTER_FREELANCING_ITEMS) {
      if (existingItemIds.has(item.itemId)) continue;
      if (latestStarterRegistry.d.includes(item.itemId)) continue;
      await adminSaveFreelancingItem({
        itemId: item.itemId,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        name: item.name,
        shortDescription: item.shortDescription,
        description: item.description,
        imageUrl: item.imageUrl,
        galleryUrls: item.galleryUrls,
        regularPriceBdt: item.regularPriceBdt,
        sellingPriceBdt: item.sellingPriceBdt,
        resellerPriceBdt: item.resellerPriceBdt,
        packages: item.packages,
        availabilityStatus: 'available',
        enabled: true,
        publicationStatus: 'published',
        displayOrder: item.displayOrder,
        featured: item.featured,
        deliveryNote: item.deliveryNote,
        fulfillmentInstructions: item.fulfillmentInstructions,
      });
      itemsCreated++;
    }

    return { categoriesCreated, itemsCreated };
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      throw new Error(
        'Firestore কোটা সীমা অতিক্রম করায় স্টার্টার ক্যাটালগ সিঙ্ক করা যায়নি। কোটা রিসেট হওয়ার পর পুনরায় চেষ্টা করুন।'
      );
    }
    return handleFirestoreError(
      err,
      OperationType.WRITE,
      FRANCHISING_ITEMS_COLLECTION
    );
  }
}

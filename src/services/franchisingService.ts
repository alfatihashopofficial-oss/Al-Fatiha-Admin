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
import {
  CursorPageResult,
  RequestCoalescer,
  TtlReadCache,
  normalizeSafePageSize,
  sliceCursorPageDocs,
} from '../utils/firestoreReadOptimizer';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  isCurrentFirebaseUserVerifiedSuperAdmin,
  isVerifiedSuperAdminUser,
  recordAdminAuditLog,
} from './adminService';
import {
  FranchisingCategory,
  FranchisingCategoryBanner,
  FranchisingCategoryBannerActionType,
  FranchisingItem,
  FranchisingItemAvailability,
  FranchisingOrderPaymentMethod,
  FranchisingOrderRecord,
  FranchisingOrderStatus,
  FranchisingPackageOption,
  FranchisingPrivateSecret,
  FranchisingPublicationStatus,
} from '../types/commerce';

export const FRANCHISING_CATEGORIES_COLLECTION = 'franchisingCategories';
export const FRANCHISING_ITEMS_COLLECTION = 'franchisingItems';
export const FRANCHISING_ORDERS_COLLECTION = 'franchisingOrders';
export const FRANCHISING_ORDER_INTERNAL_NOTES_COLLECTION = 'franchisingOrderInternalNotes';
export const FRANCHISING_PRIVATE_SECRETS_COLLECTION = 'franchisingPrivateSecrets';

const FIRESTORE_REST_DOCUMENTS_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const FRANCHISING_SYNC_EVENT = 'alfatiha-franchising-updated';

// ============================================================================
// 4 CORE BUILT-IN CATEGORIES (ALWAYS AVAILABLE IN ADMIN & STOREFRONT)
// ============================================================================

export const STARTER_FRANCHISING_CATEGORIES = [
  {
    categoryId: 'cat-digital-products',
    nameBn: 'ডিজিটাল প্রোডাক্টস',
    nameEn: 'Digital Products',
    slug: 'digital-products',
    description:
      'ChatGPT, Claude, Canva Pro, Google Gemini, অন্যান্য AI টুলস এবং প্রিমিয়াম সফটওয়্যার সাবস্ক্রিপশন।',
    orderIndex: 1,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'প্রিমিয়াম AI টুলস ও ডিজিটাল সাবস্ক্রিপশন',
      subtitleBn: 'ChatGPT Plus, Claude Pro, Canva Pro ও Google Gemini ভেরিফায়েড রিসেলার রেটে',
      ctaLabelBn: 'সাবস্ক্রিপশন দেখুন',
      actionType: 'none' as const,
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'cat-social-media-services',
    nameBn: 'সোশ্যাল মিডিয়া মার্কেটিং সার্ভিসেস',
    nameEn: 'Social Media Marketing Services',
    slug: 'social-media-services',
    description:
      'FB Page Followers, FB Page Likes, Instagram Followers, YouTube Subscribers, Views ও অর্গানিক SMM সার্ভিস।',
    orderIndex: 2,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1611162617213-7d7a39e9b1d7?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'সোশ্যাল মিডিয়া মার্কেটিং ও গ্রোথ সার্ভিস',
      subtitleBn: 'Facebook Page Followers, Likes, Instagram ও YouTube প্রমোশনাল প্যাকেজ',
      ctaLabelBn: 'SMM প্যাকেজ দেখুন',
      actionType: 'none' as const,
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'cat-page-design-services',
    nameBn: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস',
    nameEn: 'Page Design and Creative Services',
    slug: 'page-design-services',
    description:
      'প্রফেশনাল FB Page Design, FB Cover Design, Logo Design, Social Media Post Design ও Business Banner Design।',
    orderIndex: 3,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1626785774573-4b799315345d?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'পেইজ ডিজাইন, লোগো ও ক্রিয়েটিভ ব্র্যান্ডিং',
      subtitleBn: 'আপনার বিজনেস পেইজের জন্য কাস্টম লোগো, কভার ও প্রোমোশনাল ব্যানার ডিজাইন',
      ctaLabelBn: 'ডিজাইন সার্ভিস দেখুন',
      actionType: 'none' as const,
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
  {
    categoryId: 'cat-other-digital-services',
    nameBn: 'অন্যান্য ডিজিটাল সার্ভিস',
    nameEn: 'Other Digital Services',
    slug: 'other-digital-services',
    description:
      'ডোমেইন-হোস্টিং কনসালটেশন, ই-কমার্স স্টোর সেটআপ, পিক্সেল ও অ্যাড অ্যাকাউন্ট টেকনিক্যাল সার্ভিস।',
    orderIndex: 4,
    banner: {
      enabled: true,
      imageUrl:
        'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1600&q=80',
      titleBn: 'ই-কমার্স ও টেকনিক্যাল ডিজিটাল সার্ভিস',
      subtitleBn: 'Meta Pixel সেটআপ, ডোমেইন ভেরিফিকেশন ও বিজনেস টেকনিক্যাল সহায়তা',
      ctaLabelBn: 'সার্ভিস দেখুন',
      actionType: 'none' as const,
      actionTarget: '',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  },
] as const;

export function mergeWithCoreFranchisingCategories(
  firestoreCategories: FranchisingCategory[],
  includeDisabled = false
): FranchisingCategory[] {
  const byId = new Map<string, FranchisingCategory>();
  for (const cat of firestoreCategories) {
    if (cat && cat.categoryId && !isFreelancingNamespaceDocId(cat.categoryId)) {
      byId.set(cat.categoryId, cat);
    }
  }

  for (const core of STARTER_FRANCHISING_CATEGORIES) {
    if (!byId.has(core.categoryId)) {
      byId.set(core.categoryId, {
        ...core,
        enabled: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
    } else {
      const existing = byId.get(core.categoryId)!;
      // Preserve existing Firestore category and fill default banner only if banner was never explicitly removed
      if (existing.banner === undefined) {
        byId.set(core.categoryId, {
          ...existing,
          banner: core.banner,
        });
      }
    }
  }

  const merged = Array.from(byId.values());
  const filtered = includeDisabled ? merged : merged.filter((c) => c.enabled !== false);
  return filtered.sort(
    (a, b) => a.orderIndex - b.orderIndex || a.nameEn.localeCompare(b.nameEn)
  );
}

// ============================================================================
// PHASE-1 & PHASE-2 DUAL-SCHEMA METADATA ENCODING (LOSSLESS FALLBACK)
// ============================================================================

const FRN_ITEM_META_REGEX = /\n?<!--FRN_META:([\s\S]*?)-->$/;
const FRN_CAT_BANNER_REGEX = /\n?<!--FRN_BANNER:([\s\S]*?)-->$/;

export interface EncodedFranchisingItemMeta {
  sellingPriceBdt?: number;
  displayOrder?: number;
  featured?: boolean;
  fulfillmentInstructions?: string;
  packages?: FranchisingPackageOption[];
  galleryUrls?: string[];
}

export function decodeFranchisingItemMetaFromDescription(rawDescription: string): {
  cleanDescription: string;
  meta: EncodedFranchisingItemMeta | null;
} {
  const str = String(rawDescription || '');
  const match = str.match(FRN_ITEM_META_REGEX);
  if (!match) {
    return { cleanDescription: str, meta: null };
  }
  const cleanDescription = str.slice(0, match.index ?? str.length).trimEnd();
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed === 'object') {
      return { cleanDescription, meta: parsed as EncodedFranchisingItemMeta };
    }
  } catch {
    // Ignore malformed metadata
  }
  return { cleanDescription, meta: null };
}

export function encodeFranchisingItemMetaIntoDescription(
  cleanDescription: string,
  meta: EncodedFranchisingItemMeta
): string {
  const baseText = decodeFranchisingItemMetaFromDescription(cleanDescription).cleanDescription.trim() || 'Franchising Service';
  const compactMeta: EncodedFranchisingItemMeta = {
    ...(meta.sellingPriceBdt !== undefined ? { sellingPriceBdt: meta.sellingPriceBdt } : {}),
    ...(meta.displayOrder !== undefined ? { displayOrder: meta.displayOrder } : {}),
    ...(typeof meta.featured === 'boolean' ? { featured: meta.featured } : {}),
    ...(meta.fulfillmentInstructions ? { fulfillmentInstructions: meta.fulfillmentInstructions.slice(0, 1200) } : {}),
    ...(Array.isArray(meta.packages) && meta.packages.length > 0 ? { packages: meta.packages } : {}),
  };

  // Only include galleryUrls that fit comfortably within Firestore's 8000-character description limit
  if (Array.isArray(meta.galleryUrls) && meta.galleryUrls.length > 0) {
    const safeGallery: string[] = [];
    for (const url of meta.galleryUrls) {
      const candidate = [...safeGallery, url];
      const testJson = JSON.stringify({ ...compactMeta, galleryUrls: candidate });
      if (baseText.length + testJson.length + 25 <= 7900) {
        safeGallery.push(url);
      }
    }
    if (safeGallery.length > 0) {
      compactMeta.galleryUrls = safeGallery;
    }
  }

  const jsonStr = JSON.stringify(compactMeta);
  const marker = `\n<!--FRN_META:${jsonStr}-->`;
  const maxBaseLen = Math.max(1, 7950 - marker.length);
  return `${baseText.slice(0, maxBaseLen)}${marker}`;
}

export function decodeFranchisingCategoryBannerFromDescription(rawDescription: string): {
  cleanDescription: string;
  banner: FranchisingCategoryBanner | null | undefined;
} {
  const str = String(rawDescription || '');
  const match = str.match(FRN_CAT_BANNER_REGEX);
  if (!match) {
    return { cleanDescription: str, banner: undefined };
  }
  const cleanDescription = str.slice(0, match.index ?? str.length).trimEnd();
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed === null) {
      return { cleanDescription, banner: null };
    }
    if (parsed && typeof parsed === 'object') {
      return { cleanDescription, banner: mapCategoryBanner(parsed) };
    }
  } catch {
    // Ignore malformed metadata
  }
  return { cleanDescription, banner: undefined };
}

export function encodeFranchisingCategoryBannerIntoDescription(
  cleanDescription: string,
  banner: FranchisingCategoryBanner | null | undefined
): string {
  const baseText = decodeFranchisingCategoryBannerFromDescription(cleanDescription).cleanDescription.trim();
  if (banner === undefined) return baseText.slice(0, 1000);
  const jsonStr = JSON.stringify(banner);
  const marker = `\n<!--FRN_BANNER:${jsonStr}-->`;
  if (marker.length > 920) {
    // If banner imageUrl is a large dataUrl that exceeds description's 1000-char limit, keep clean description
    return baseText.slice(0, 1000);
  }
  const maxBaseLen = Math.max(0, 990 - marker.length);
  return `${baseText.slice(0, maxBaseLen)}${marker}`;
}

// ============================================================================
// UTILITY HELPERS
// ============================================================================

export function normalizeTimestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

export function sanitizeFranchisingSlug(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'category'
  );
}

export function sanitizeFranchisingDocId(prefix: string, label: string): string {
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

export function isSafeBannerDestinationUrl(
  actionType: FranchisingCategoryBannerActionType,
  actionTarget: string
): boolean {
  const target = (actionTarget || '').trim();
  if (actionType === 'none' || !target) return true;
  if (actionType === 'category' || actionType === 'item') {
    return /^[a-zA-Z0-9_-]{1,128}$/.test(target);
  }
  if (actionType === 'route') {
    return target.startsWith('/') && !target.startsWith('//');
  }
  if (actionType === 'external_url') {
    try {
      const parsed = new URL(target);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }
  return false;
}

export function computeFranchisingDiscountPercent(
  regularPriceBdt: number,
  resellerPriceBdt: number
): number {
  if (
    !Number.isFinite(regularPriceBdt) ||
    !Number.isFinite(resellerPriceBdt) ||
    regularPriceBdt <= 0 ||
    resellerPriceBdt >= regularPriceBdt
  ) {
    return 0;
  }
  return Math.round(((regularPriceBdt - resellerPriceBdt) / regularPriceBdt) * 100);
}

export function getEffectiveFranchisingItemPrices(
  item: FranchisingItem,
  packageId?: string
): {
  selectedPackage: FranchisingPackageOption | null;
  regularPriceBdt: number;
  sellingPriceBdt: number;
  resellerPriceBdt: number;
  hasPackageRange: boolean;
  minResellerPriceBdt: number;
} {
  const packages = Array.isArray(item.packages)
    ? item.packages.filter((pkg) => pkg && pkg.enabled !== false && pkg.resellerPriceBdt > 0)
    : [];

  const matched = packageId ? packages.find((p) => p.packageId === packageId) || null : null;
  const fallbackLowest =
    packages.length > 0
      ? packages.reduce((min, cur) => (cur.resellerPriceBdt < min.resellerPriceBdt ? cur : min), packages[0])
      : null;

  const activePkg = matched || (packageId ? null : fallbackLowest);
  const regularPriceBdt = activePkg
    ? Math.max(0, Number(activePkg.regularPriceBdt ?? activePkg.sellingPriceBdt ?? item.regularPriceBdt ?? 0))
    : Math.max(0, Number(item.regularPriceBdt || 0));
  const sellingPriceBdt = activePkg
    ? Math.max(0, Number(activePkg.sellingPriceBdt ?? regularPriceBdt))
    : Math.max(0, Number(item.sellingPriceBdt ?? regularPriceBdt));
  const resellerPriceBdt = activePkg
    ? Math.max(0, Number(activePkg.resellerPriceBdt || item.resellerPriceBdt || 0))
    : Math.max(0, Number(item.resellerPriceBdt || 0));

  const minResellerPriceBdt =
    packages.length > 0
      ? Math.min(...packages.map((p) => Number(p.resellerPriceBdt || 0)).filter((v) => v > 0))
      : resellerPriceBdt;

  return {
    selectedPackage: matched,
    regularPriceBdt,
    sellingPriceBdt,
    resellerPriceBdt,
    hasPackageRange: packages.length > 1,
    minResellerPriceBdt:
      Number.isFinite(minResellerPriceBdt) && minResellerPriceBdt > 0
        ? minResellerPriceBdt
        : resellerPriceBdt,
  };
}

export type FranchisingSortOption = 'display_order' | 'price_asc' | 'price_desc' | 'newest';

export function filterVisibleFranchisingItems(
  items: FranchisingItem[],
  options: {
    enabledCategoryIds?: Set<string>;
    categoryId?: string;
    searchQuery?: string;
    featuredOnly?: boolean;
    availabilityFilter?: 'all' | 'available_only';
    sortBy?: FranchisingSortOption;
  } = {}
): FranchisingItem[] {
  const q = (options.searchQuery || '').trim().toLowerCase();
  const categoryFilter = options.categoryId && options.categoryId !== 'all' ? options.categoryId : '';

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
    if (options.availabilityFilter === 'available_only' && item.availabilityStatus === 'unavailable') {
      return false;
    }
    if (q) {
      const packageLabels = (item.packages || [])
        .map((p) => `${p.label} ${p.durationLabel || ''}`)
        .join(' ');
      const haystack = `${item.name} ${item.categoryName} ${item.shortDescription} ${item.description} ${packageLabels}`.toLowerCase();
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

function mapCategoryBanner(raw: unknown): FranchisingCategoryBanner | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const imageUrl = typeof obj.imageUrl === 'string' ? obj.imageUrl.trim() : '';
  const actionTypeRaw = String(obj.actionType || 'none');
  const actionType: FranchisingCategoryBannerActionType =
    actionTypeRaw === 'category' ||
    actionTypeRaw === 'item' ||
    actionTypeRaw === 'route' ||
    actionTypeRaw === 'external_url'
      ? actionTypeRaw
      : 'none';

  return {
    enabled: Boolean(obj.enabled),
    imageUrl,
    ...(typeof obj.titleBn === 'string' && obj.titleBn ? { titleBn: obj.titleBn } : {}),
    ...(typeof obj.titleEn === 'string' && obj.titleEn ? { titleEn: obj.titleEn } : {}),
    ...(typeof obj.subtitleBn === 'string' && obj.subtitleBn ? { subtitleBn: obj.subtitleBn } : {}),
    ...(typeof obj.ctaLabelBn === 'string' && obj.ctaLabelBn ? { ctaLabelBn: obj.ctaLabelBn } : {}),
    actionType,
    ...(typeof obj.actionTarget === 'string' && obj.actionTarget ? { actionTarget: obj.actionTarget } : {}),
    ...(typeof obj.openInNewTab === 'boolean' ? { openInNewTab: obj.openInNewTab } : {}),
    ...(typeof obj.updatedByEmail === 'string' && obj.updatedByEmail
      ? { updatedByEmail: obj.updatedByEmail }
      : {}),
    updatedAt: normalizeTimestampToIso(obj.updatedAt),
  };
}

function mapPackageOptions(raw: unknown): FranchisingPackageOption[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const normalized: FranchisingPackageOption[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!p || typeof p !== 'object') continue;
    const obj = p as Record<string, unknown>;
    const packageId = String(obj.packageId || `pkg-${i + 1}`).trim();
    const label = String(obj.label || '').trim();
    const resellerPriceBdt = Number(obj.resellerPriceBdt || 0);
    if (!packageId || !label || !Number.isFinite(resellerPriceBdt) || resellerPriceBdt <= 0) continue;
    normalized.push({
      packageId,
      label,
      ...(typeof obj.durationLabel === 'string' && obj.durationLabel.trim()
        ? { durationLabel: obj.durationLabel.trim() }
        : {}),
      ...(obj.regularPriceBdt !== undefined && Number.isFinite(Number(obj.regularPriceBdt))
        ? { regularPriceBdt: Math.max(0, Number(obj.regularPriceBdt)) }
        : {}),
      ...(obj.sellingPriceBdt !== undefined && Number.isFinite(Number(obj.sellingPriceBdt))
        ? { sellingPriceBdt: Math.max(0, Number(obj.sellingPriceBdt)) }
        : {}),
      resellerPriceBdt: Math.round(resellerPriceBdt * 100) / 100,
      enabled: obj.enabled !== false,
    });
  }
  return normalized.length > 0 ? normalized : undefined;
}

export function mapDocToFranchisingCategory(
  id: string,
  data: Record<string, unknown>
): FranchisingCategory {
  const { cleanDescription, banner: encodedBanner } = decodeFranchisingCategoryBannerFromDescription(
    String(data.description || '')
  );
  const topBanner = mapCategoryBanner(data.banner);
  const resolvedBanner = topBanner !== undefined ? topBanner : encodedBanner;

  return {
    categoryId: typeof data.categoryId === 'string' && data.categoryId ? data.categoryId : id,
    nameBn: String(data.nameBn || data.nameEn || 'ক্যাটাগরি'),
    nameEn: String(data.nameEn || data.nameBn || 'Category'),
    slug: String(data.slug || sanitizeFranchisingSlug(String(data.nameEn || id))),
    description: cleanDescription,
    orderIndex: Number.isFinite(Number(data.orderIndex)) ? Number(data.orderIndex) : 0,
    enabled: data.enabled !== false,
    ...(resolvedBanner ? { banner: resolvedBanner } : {}),
    createdByEmail: typeof data.createdByEmail === 'string' ? data.createdByEmail : undefined,
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: normalizeTimestampToIso(data.createdAt),
    updatedAt: normalizeTimestampToIso(data.updatedAt),
  };
}

export function mapDocToFranchisingItem(id: string, data: Record<string, unknown>): FranchisingItem {
  const availability: FranchisingItemAvailability =
    data.availabilityStatus === 'limited' || data.availabilityStatus === 'unavailable'
      ? data.availabilityStatus
      : 'available';
  const publicationStatus: FranchisingPublicationStatus =
    data.publicationStatus === 'draft' ? 'draft' : 'published';

  const { cleanDescription, meta } = decodeFranchisingItemMetaFromDescription(
    String(data.description || '')
  );

  const rawGallery = Array.isArray(data.galleryUrls)
    ? data.galleryUrls
    : Array.isArray(meta?.galleryUrls)
    ? meta.galleryUrls
    : undefined;

  const galleryUrls = rawGallery
    ? rawGallery.map((u) => String(u || '').trim()).filter(Boolean).slice(0, 6)
    : undefined;

  const packages = mapPackageOptions(data.packages ?? meta?.packages);

  const rawSellingPrice =
    data.sellingPriceBdt !== undefined ? data.sellingPriceBdt : meta?.sellingPriceBdt;
  const rawDisplayOrder =
    data.displayOrder !== undefined ? data.displayOrder : meta?.displayOrder;
  const rawFeatured =
    typeof data.featured === 'boolean'
      ? data.featured
      : typeof meta?.featured === 'boolean'
      ? meta.featured
      : undefined;
  const rawFulfillment =
    typeof data.fulfillmentInstructions === 'string' && data.fulfillmentInstructions
      ? data.fulfillmentInstructions
      : typeof meta?.fulfillmentInstructions === 'string' && meta.fulfillmentInstructions
      ? meta.fulfillmentInstructions
      : undefined;

  return {
    itemId: typeof data.itemId === 'string' && data.itemId ? data.itemId : id,
    categoryId: String(data.categoryId || 'cat-digital-products'),
    categoryName: String(data.categoryName || 'Digital Products'),
    name: String(data.name || 'Franchising Service'),
    shortDescription: String(data.shortDescription || ''),
    description: cleanDescription,
    imageUrl: String(data.imageUrl || ''),
    ...(galleryUrls && galleryUrls.length > 0 ? { galleryUrls } : {}),
    ...(packages ? { packages } : {}),
    ...(rawSellingPrice !== undefined && Number.isFinite(Number(rawSellingPrice))
      ? { sellingPriceBdt: Math.max(0, Number(rawSellingPrice)) }
      : {}),
    regularPriceBdt: Math.max(0, Number(data.regularPriceBdt || 0)),
    resellerPriceBdt: Math.max(0, Number(data.resellerPriceBdt || 0)),
    availabilityStatus: availability,
    enabled: data.enabled !== false,
    publicationStatus,
    ...(rawDisplayOrder !== undefined && Number.isFinite(Number(rawDisplayOrder))
      ? { displayOrder: Math.max(0, Math.round(Number(rawDisplayOrder))) }
      : {}),
    ...(typeof rawFeatured === 'boolean' ? { featured: rawFeatured } : {}),
    deliveryNote: typeof data.deliveryNote === 'string' ? data.deliveryNote : undefined,
    ...(rawFulfillment ? { fulfillmentInstructions: rawFulfillment } : {}),
    createdByUid: String(data.createdByUid || ''),
    createdByEmail: String(data.createdByEmail || ''),
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: normalizeTimestampToIso(data.createdAt),
    updatedAt: normalizeTimestampToIso(data.updatedAt),
  };
}

export function mapDocToFranchisingPrivateSecret(
  id: string,
  data: Record<string, unknown>
): FranchisingPrivateSecret {
  return {
    itemId: typeof data.itemId === 'string' && data.itemId ? data.itemId : id,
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

export function mapDocToFranchisingOrder(id: string, data: Record<string, unknown>): FranchisingOrderRecord {
  const status: FranchisingOrderStatus =
    data.status === 'confirmed' ||
    data.status === 'processing' ||
    data.status === 'completed' ||
    data.status === 'cancelled'
      ? data.status
      : 'pending';

  const paymentMethod: FranchisingOrderPaymentMethod | undefined =
    data.paymentMethod === 'wallet' || data.paymentMethod === 'manual_reference'
      ? data.paymentMethod
      : undefined;

  const paymentStatus =
    data.paymentStatus === 'pending_verification' ||
    data.paymentStatus === 'wallet_reserved' ||
    data.paymentStatus === 'wallet_finalized' ||
    data.paymentStatus === 'wallet_refunded'
      ? data.paymentStatus
      : undefined;

  return {
    orderId: typeof data.orderId === 'string' && data.orderId ? data.orderId : id,
    itemId: String(data.itemId || ''),
    itemName: String(data.itemName || ''),
    categoryId: String(data.categoryId || ''),
    categoryName: String(data.categoryName || ''),
    imageUrl: String(data.imageUrl || ''),
    ...(typeof data.selectedPackageId === 'string' && data.selectedPackageId
      ? { selectedPackageId: data.selectedPackageId }
      : {}),
    ...(typeof data.selectedPackageLabel === 'string' && data.selectedPackageLabel
      ? { selectedPackageLabel: data.selectedPackageLabel }
      : {}),
    ownerUid: String(data.ownerUid || ''),
    ownerName: String(data.ownerName || ''),
    ownerEmail: String(data.ownerEmail || ''),
    customerName: String(data.customerName || ''),
    customerPhone: String(data.customerPhone || ''),
    targetUrlOrAccount: String(data.targetUrlOrAccount || ''),
    customerNotes: String(data.customerNotes || ''),
    paymentReference: String(data.paymentReference || ''),
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(typeof data.walletHoldTxnId === 'string' && data.walletHoldTxnId
      ? { walletHoldTxnId: data.walletHoldTxnId }
      : {}),
    ...(typeof data.walletFinalizeTxnId === 'string' && data.walletFinalizeTxnId
      ? { walletFinalizeTxnId: data.walletFinalizeTxnId }
      : {}),
    ...(typeof data.walletRefundTxnId === 'string' && data.walletRefundTxnId
      ? { walletRefundTxnId: data.walletRefundTxnId }
      : {}),
    ...(typeof data.fulfillmentVerified === 'boolean'
      ? { fulfillmentVerified: data.fulfillmentVerified }
      : {}),
    ...(typeof data.fulfillmentReference === 'string' && data.fulfillmentReference
      ? { fulfillmentReference: data.fulfillmentReference }
      : {}),
    ...(data.fulfilledAt ? { fulfilledAt: normalizeTimestampToIso(data.fulfilledAt) } : {}),
    ...(typeof data.fulfilledByEmail === 'string' && data.fulfilledByEmail
      ? { fulfilledByEmail: data.fulfilledByEmail }
      : {}),
    quantity: Math.max(1, Number(data.quantity || 1)),
    regularPriceBdt: Math.max(0, Number(data.regularPriceBdt || 0)),
    resellerUnitPriceBdt: Math.max(0, Number(data.resellerUnitPriceBdt || 0)),
    totalAmountBdt: Math.max(0, Number(data.totalAmountBdt || 0)),
    status,
    adminNote: String(data.adminNote || ''),
    ...(typeof data.customerUpdateNote === 'string' && data.customerUpdateNote
      ? { customerUpdateNote: data.customerUpdateNote }
      : {}),
    ...(typeof data.cancelReason === 'string' && data.cancelReason
      ? { cancelReason: data.cancelReason }
      : {}),
    statusHistory: Array.isArray(data.statusHistory)
      ? data.statusHistory
          .filter((ev: any) => ev && typeof ev === 'object')
          .map((ev: any, idx: number) => ({
            eventId: String(ev.eventId || `EVT-${idx + 1}`),
            ...(typeof ev.previousStatus === 'string' && ev.previousStatus
              ? { previousStatus: ev.previousStatus as FranchisingOrderStatus }
              : {}),
            status: (ev.status === 'confirmed' ||
            ev.status === 'processing' ||
            ev.status === 'completed' ||
            ev.status === 'cancelled'
              ? ev.status
              : 'pending') as FranchisingOrderStatus,
            note: String(ev.note || ''),
            ...(typeof ev.customerNote === 'string' && ev.customerNote
              ? { customerNote: ev.customerNote }
              : {}),
            ...(typeof ev.reason === 'string' && ev.reason ? { reason: ev.reason } : {}),
            ...(typeof ev.updatedByUid === 'string' && ev.updatedByUid
              ? { updatedByUid: ev.updatedByUid }
              : {}),
            updatedByEmail: String(ev.updatedByEmail || ''),
            updatedAt: normalizeTimestampToIso(ev.updatedAt),
          }))
      : [],
    idempotencyKey: String(data.idempotencyKey || ''),
    updatedByEmail: typeof data.updatedByEmail === 'string' ? data.updatedByEmail : undefined,
    createdAt: normalizeTimestampToIso(data.createdAt),
    updatedAt: normalizeTimestampToIso(data.updatedAt),
  };
}

// ============================================================================
// FIRESTORE REST API FALLBACK & WRITE CONFIRMATION HELPERS
// ============================================================================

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

function decodeRestDoc(docObj: {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}): { id: string; data: Record<string, unknown> } {
  const name = String(docObj?.name || '');
  const id = name.split('/').pop() || '';
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(docObj?.fields || {})) {
    data[k] = decodeRestVal(v);
  }
  return { id, data };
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

async function restWriteFranchisingDocument(
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি।');
  const token = await getValidIdTokenSafe(user);
  if (!token) throw new Error('অ্যাডমিন টোকেন যাচাই করা যায়নি।');

  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (v === undefined) continue;
    fields[k] = encodeRestVal(v);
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
    throw new Error(`Firestore REST write failed (${res.status}): ${errText}`);
  }
}

async function restReadFranchisingDocument(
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
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const json = await res.json();
  return decodeRestDoc(json).data;
}

async function confirmFranchisingDocumentSaved(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  if (isQuotaCircuitOpen()) return null;
  try {
    const snap = await getDoc(doc(db, collectionName, docId));
    if (snap.exists()) {
      return snap.data() as Record<string, unknown>;
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) return null;
    // Fallback to REST verification for non-quota errors
  }
  return await restReadFranchisingDocument(collectionName, docId);
}

function dispatchFranchisingCatalogSyncEvent(): void {
  invalidateFranchisingReadCaches();
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(FRANCHISING_SYNC_EVENT));
  }
}

// Strict 18-key Phase-1-compliant payload builder for franchisingItems
export function buildPhase1CompatibleFranchisingItemRecord(
  item: FranchisingItem
): Record<string, unknown> {
  const encodedDescription = encodeFranchisingItemMetaIntoDescription(item.description, {
    sellingPriceBdt: item.sellingPriceBdt ?? item.regularPriceBdt,
    displayOrder: item.displayOrder ?? 0,
    featured: Boolean(item.featured),
    fulfillmentInstructions: item.fulfillmentInstructions,
    packages: item.packages,
    galleryUrls: item.galleryUrls,
  });

  return {
    itemId: item.itemId,
    categoryId: item.categoryId,
    categoryName: item.categoryName.slice(0, 160),
    name: item.name.slice(0, 240),
    shortDescription: (item.shortDescription || '').slice(0, 500),
    description: encodedDescription,
    imageUrl: (item.imageUrl || '').slice(0, 900000),
    regularPriceBdt: Math.max(0, Number(item.regularPriceBdt || 0)),
    resellerPriceBdt: Math.max(1, Number(item.resellerPriceBdt || 1)),
    availabilityStatus: item.availabilityStatus,
    enabled: Boolean(item.enabled),
    publicationStatus: item.publicationStatus,
    deliveryNote: (item.deliveryNote || '').slice(0, 1000),
    createdByUid: item.createdByUid,
    createdByEmail: item.createdByEmail.slice(0, 180),
    updatedByEmail: (item.updatedByEmail || item.createdByEmail).slice(0, 180),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

// Strict 11-key Phase-1-compliant payload builder for franchisingCategories
export function buildPhase1CompatibleFranchisingCategoryRecord(
  cat: FranchisingCategory
): Record<string, unknown> {
  const encodedDescription = encodeFranchisingCategoryBannerIntoDescription(
    cat.description,
    cat.banner
  );
  return {
    categoryId: cat.categoryId,
    nameBn: cat.nameBn.slice(0, 120),
    nameEn: cat.nameEn.slice(0, 120),
    slug: cat.slug.slice(0, 120),
    description: encodedDescription,
    orderIndex: Math.max(0, Math.min(10000, Math.round(Number(cat.orderIndex || 0)))),
    enabled: Boolean(cat.enabled),
    createdByEmail: (cat.createdByEmail || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180),
    updatedByEmail: (cat.updatedByEmail || cat.createdByEmail || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180),
    createdAt: cat.createdAt,
    updatedAt: cat.updatedAt,
  };
}

async function writeFranchisingRecordDualSchema(
  collectionName: string,
  docId: string,
  phase2Payload: Record<string, unknown>,
  phase1Payload: Record<string, unknown>
): Promise<void> {
  try {
    await setDoc(doc(db, collectionName, docId), phase2Payload);
    return;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      // Remote database is enforcing Phase 1 strict hasOnly keys; retry immediately with Phase-1-compatible payload
      try {
        await setDoc(doc(db, collectionName, docId), phase1Payload);
        return;
      } catch (errPhase1) {
        if (!isPermissionDeniedError(errPhase1)) {
          await restWriteFranchisingDocument(collectionName, docId, phase1Payload);
          return;
        }
        throw errPhase1;
      }
    }
    // Network/WebSocket interruption fallback to REST API
    try {
      await restWriteFranchisingDocument(collectionName, docId, phase2Payload);
      return;
    } catch (restErr) {
      if (isPermissionDeniedError(restErr)) {
        await restWriteFranchisingDocument(collectionName, docId, phase1Payload);
        return;
      }
      throw restErr;
    }
  }
}

// ============================================================================
// REAL-TIME STOREFRONT SUBSCRIPTIONS (RESELLER-SAFE — NO PRIVATE SECRETS)
// ============================================================================

export function isFreelancingNamespaceDocId(id: string | undefined): boolean {
  const clean = String(id || '').trim().toLowerCase();
  return (
    clean.startsWith('flc-') ||
    clean.startsWith('flccat-') ||
    clean.startsWith('flcitem-') ||
    clean.startsWith('freelancing-')
  );
}

export interface SharedFranchisingRawDoc {
  id: string;
  data: Record<string, unknown>;
}

const franchisingPublicRawCache = new TtlReadCache<SharedFranchisingRawDoc[]>({
  defaultTtlMs: 60 * 1000,
  maxEntries: 20,
  scope: 'public',
});
const franchisingPrivateRawCache = new TtlReadCache<SharedFranchisingRawDoc[]>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 60,
  scope: 'private',
});
const franchisingPrivateSecretsCache = new TtlReadCache<Record<string, Record<string, unknown>>>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 10,
  scope: 'private',
});
const franchisingAdminOrdersPageCache = new TtlReadCache<
  CursorPageResult<FranchisingOrderRecord, QueryDocumentSnapshot<DocumentData>>
>({
  defaultTtlMs: 30 * 1000,
  maxEntries: 40,
  scope: 'private',
});
const franchisingRequestCoalescer = new RequestCoalescer();

export function invalidateFranchisingReadCaches(): void {
  franchisingPublicRawCache.clear();
  franchisingPrivateRawCache.clear();
  franchisingPrivateSecretsCache.clear();
  franchisingAdminOrdersPageCache.clear();
}

export function isVerifiedAdminEmailForFranchising(
  userOverride?: { email?: string | null; emailVerified?: boolean } | null
): boolean {
  if (userOverride !== undefined) {
    return isVerifiedSuperAdminUser(userOverride);
  }
  return isCurrentFirebaseUserVerifiedSuperAdmin();
}

function mapSnapshotToRawDocs(
  docs: Array<{ id: string; data: () => unknown }>
): SharedFranchisingRawDoc[] {
  return docs.map((d) => ({
    id: d.id,
    data: (d.data() as Record<string, unknown>) || {},
  }));
}

/**
 * Shared multicast Firestore stream for enabled `franchisingCategories`.
 * Reused by BOTH `franchisingService` and `freelancingService` so identical queries open only 1 listener.
 */
export function subscribeToSharedEnabledFranchisingCategoriesRaw(
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cacheKey = 'shared:franchisingCategories:enabled';
  const getInitial = () => franchisingPublicRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const q = query(
        collection(db, FRANCHISING_CATEGORIES_COLLECTION),
        where('enabled', '==', true)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs);
          franchisingPublicRawCache.set(cacheKey, raw);
          emit(raw);
        },
        (error) => {
          emit(getInitial());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('ফ্র্যাঞ্চাইজিং ক্যাটাগরি লোড করতে সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );
    },
  });
}

/**
 * Shared multicast Firestore stream for published & enabled `franchisingItems`.
 * Reused by BOTH `franchisingService` and `freelancingService` — eliminates 2x collection scans.
 */
export function subscribeToSharedPublishedFranchisingItemsRaw(
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cacheKey = 'shared:franchisingItems:published';
  const getInitial = () => franchisingPublicRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const q = query(
        collection(db, FRANCHISING_ITEMS_COLLECTION),
        where('publicationStatus', '==', 'published'),
        where('enabled', '==', true)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs);
          franchisingPublicRawCache.set(cacheKey, raw);
          emit(raw);
        },
        (error) => {
          emit(getInitial());
          if (isFirestoreQuotaError(error) || isOfflineOrTokenServiceError(error)) {
            emitError(new Error('ফ্র্যাঞ্চাইজিং সার্ভিস লোড করতে সমস্যা হচ্ছে।'));
            return;
          }
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );
    },
  });
}

/**
 * Shared multicast Firestore stream for an authenticated user's own `franchisingOrders`.
 * Strictly scoped to `ownerUid` and backed by private cache (cleared on logout/account switch).
 */
export function subscribeToSharedUserFranchisingOrdersRaw(
  ownerUid: string,
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanUid = String(ownerUid || '').trim();
  if (!cleanUid) {
    onDocs([]);
    return () => {};
  }
  const cacheKey = `shared:franchisingOrders:user:${cleanUid}`;
  const getInitial = () => franchisingPrivateRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      const q = query(
        collection(db, FRANCHISING_ORDERS_COLLECTION),
        where('ownerUid', '==', cleanUid)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs).filter(
            (d) => String(d.data.ownerUid || '').trim() === cleanUid
          );
          franchisingPrivateRawCache.set(cacheKey, raw);
          emit(raw);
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

export function subscribeToSharedAdminFranchisingCategoriesRaw(
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isVerifiedAdminEmailForFranchising()) {
    onDocs([]);
    return () => {};
  }
  const cacheKey = 'shared:franchisingCategories:admin';
  const getInitial = () => franchisingPrivateRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      return onSnapshot(
        collection(db, FRANCHISING_CATEGORIES_COLLECTION),
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs);
          franchisingPrivateRawCache.set(cacheKey, raw);
          emit(raw);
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

export function subscribeToSharedAdminFranchisingItemsRaw(
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isVerifiedAdminEmailForFranchising()) {
    onDocs([]);
    return () => {};
  }
  const cacheKey = 'shared:franchisingItems:admin';
  const getInitial = () => franchisingPrivateRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      return onSnapshot(
        collection(db, FRANCHISING_ITEMS_COLLECTION),
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs);
          franchisingPrivateRawCache.set(cacheKey, raw);
          emit(raw);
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

export function subscribeToSharedAdminFranchisingOrdersRaw(
  onDocs: (docs: SharedFranchisingRawDoc[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isVerifiedAdminEmailForFranchising()) {
    onDocs([]);
    return () => {};
  }
  const cacheKey = 'shared:franchisingOrders:admin';
  const getInitial = () => franchisingPrivateRawCache.get(cacheKey) ?? [];

  if (isQuotaCircuitOpen()) {
    onDocs(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<SharedFranchisingRawDoc[]>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onDocs,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      return onSnapshot(
        collection(db, FRANCHISING_ORDERS_COLLECTION),
        (snapshot) => {
          const raw = mapSnapshotToRawDocs(snapshot.docs);
          franchisingPrivateRawCache.set(cacheKey, raw);
          emit(raw);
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

async function fetchFranchisingPrivateSecretsFallbackCoalesced(): Promise<
  Record<string, Record<string, unknown>>
> {
  const sharedCacheKey = 'shared:franchisingPrivateSecrets:admin';
  const cacheKey = 'admin:franchisingPrivateSecrets:vault';
  const cached =
    franchisingPrivateSecretsCache.get(cacheKey) ??
    franchisingPrivateSecretsCache.get(sharedCacheKey);
  if (cached) return cached;
  if (isQuotaCircuitOpen()) return {};

  return franchisingRequestCoalescer.coalesce(cacheKey, async () => {
    if (isQuotaCircuitOpen()) return {};
    const user = auth.currentUser;
    if (!user || !isVerifiedAdminEmailForFranchising()) return {};
    try {
      const token = await getValidIdTokenSafe(user);
      if (!token) return {};
      const res = await fetch('/api/admin/franchising/private-secrets', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 429) {
        isFirestoreQuotaError(new Error('429 quota exceeded'));
        return {};
      }
      if (!res.ok) return {};
      const json = (await res.json()) as {
        ok?: boolean;
        secretsByItemId?: Record<string, Record<string, unknown>>;
      };
      if (json.ok && json.secretsByItemId) {
        franchisingPrivateSecretsCache.set(cacheKey, json.secretsByItemId);
        franchisingPrivateSecretsCache.set(sharedCacheKey, json.secretsByItemId);
        return json.secretsByItemId;
      }
    } catch {
      // Ignore fallback errors
    }
    return {};
  });
}

/**
 * Shared multicast Firestore stream for Admin `franchisingPrivateSecrets`.
 * Phase 2 Optimization: Eliminates duplicate parallel HTTP Vault fetch on mount —
 * uses coalesced HTTP Vault fetch ONLY as fallback on non-quota onSnapshot failures.
 */
export function subscribeToSharedAdminFranchisingPrivateSecretsRaw(
  onMap: (rawMap: Record<string, Record<string, unknown>>) => void,
  onError?: (err: Error) => void
): () => void {
  if (!isVerifiedAdminEmailForFranchising()) {
    onMap({});
    return () => {};
  }
  const cacheKey = 'shared:franchisingPrivateSecrets:admin';
  const getInitial = () => franchisingPrivateSecretsCache.get(cacheKey) ?? {};

  if (isQuotaCircuitOpen()) {
    onMap(getInitial());
    return () => {};
  }

  return createSharedMulticastSubscription<Record<string, Record<string, unknown>>>({
    key: cacheKey,
    getInitialValue: getInitial,
    onData: onMap,
    onError,
    startListener: (emit, emitError) => {
      if (isQuotaCircuitOpen()) {
        emit(getInitial());
        return () => {};
      }
      return onSnapshot(
        collection(db, FRANCHISING_PRIVATE_SECRETS_COLLECTION),
        (snapshot) => {
          const map: Record<string, Record<string, unknown>> = {};
          for (const d of snapshot.docs) {
            map[d.id] = (d.data() as Record<string, unknown>) || {};
          }
          franchisingPrivateSecretsCache.set(cacheKey, map);
          emit(map);
        },
        (error) => {
          if (isFirestoreQuotaError(error) || isQuotaCircuitOpen()) {
            emit(getInitial());
            emitError(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          void fetchFranchisingPrivateSecretsFallbackCoalesced().then((fallback) => {
            if (Object.keys(fallback).length > 0) {
              emit(fallback);
            }
          });
          emitError(error instanceof Error ? error : new Error(String(error)));
        }
      );
    },
  });
}

export function subscribeToEnabledFranchisingCategories(
  onData: (categories: FranchisingCategory[]) => void,
  onError?: (err: Error) => void
): () => void {
  // Emit core categories immediately so storefront is never empty while connecting
  onData(mergeWithCoreFranchisingCategories([], false));

  return subscribeToSharedEnabledFranchisingCategoriesRaw(
    (rawDocs) => {
      const mapped = rawDocs
        .filter((d) => !isFreelancingNamespaceDocId(d.id))
        .map((d) => mapDocToFranchisingCategory(d.id, d.data));
      onData(
        mergeWithCoreFranchisingCategories(
          mapped.filter((c) => !isFreelancingNamespaceDocId(c.categoryId)),
          false
        )
      );
    },
    onError
  );
}

export function subscribeToPublishedFranchisingItems(
  onData: (items: FranchisingItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedPublishedFranchisingItemsRaw(
    (rawDocs) => {
      const list = rawDocs
        .filter((d) => !isFreelancingNamespaceDocId(d.id))
        .map((d) => mapDocToFranchisingItem(d.id, d.data))
        .filter(
          (i) =>
            !isFreelancingNamespaceDocId(i.itemId) &&
            !isFreelancingNamespaceDocId(i.categoryId) &&
            i.publicationStatus === 'published' &&
            i.enabled
        )
        .sort((a, b) => {
          const ordA = a.displayOrder ?? 9999;
          const ordB = b.displayOrder ?? 9999;
          if (ordA !== ordB) return ordA - ordB;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });
      onData(list);
    },
    onError
  );
}

export function subscribeToMyFranchisingOrders(
  ownerUid: string,
  onData: (orders: FranchisingOrderRecord[]) => void,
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
            !isFreelancingNamespaceDocId(o.orderId) &&
            !isFreelancingNamespaceDocId(o.itemId) &&
            !isFreelancingNamespaceDocId(o.categoryId)
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onData(list);
    },
    onError
  );
}

// ============================================================================
// REAL-TIME ADMIN PANEL SUBSCRIPTIONS (SHARED MULTICAST — 0 DUPLICATE GETDOCS)
// ============================================================================

export function subscribeToAllFranchisingCategoriesForAdmin(
  onData: (categories: FranchisingCategory[]) => void,
  onError?: (err: Error) => void
): () => void {
  // Emit the 4 core categories immediately so the Admin Posting Form is never blocked
  onData(mergeWithCoreFranchisingCategories([], true));

  return subscribeToSharedAdminFranchisingCategoriesRaw(
    (rawDocs) => {
      const mapped = rawDocs
        .filter((d) => !isFreelancingNamespaceDocId(d.id))
        .map((d) => mapDocToFranchisingCategory(d.id, d.data));
      onData(
        mergeWithCoreFranchisingCategories(
          mapped.filter((c) => !isFreelancingNamespaceDocId(c.categoryId)),
          true
        )
      );
    },
    onError
  );
}

export function subscribeToAllFranchisingItemsForAdmin(
  onData: (items: FranchisingItem[]) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedAdminFranchisingItemsRaw(
    (rawDocs) => {
      const list = rawDocs
        .filter((d) => !isFreelancingNamespaceDocId(d.id))
        .map((d) => mapDocToFranchisingItem(d.id, d.data))
        .filter(
          (i) =>
            !isFreelancingNamespaceDocId(i.itemId) && !isFreelancingNamespaceDocId(i.categoryId)
        )
        .sort((a, b) => {
          const ordA = a.displayOrder ?? 9999;
          const ordB = b.displayOrder ?? 9999;
          if (ordA !== ordB) return ordA - ordB;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        });
      onData(list);
    },
    onError
  );
}

export function subscribeToAllFranchisingOrdersForAdmin(
  onData: (orders: FranchisingOrderRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedAdminFranchisingOrdersRaw(
    (rawDocs) => {
      const list = rawDocs
        .map((d) => mapDocToFranchisingOrder(d.id, d.data))
        .filter(
          (o) =>
            !isFreelancingNamespaceDocId(o.orderId) &&
            !isFreelancingNamespaceDocId(o.itemId) &&
            !isFreelancingNamespaceDocId(o.categoryId)
        )
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onData(list);
    },
    onError
  );
}

/**
 * Cursor-paginated Admin reader for Franchising Orders (zero composite index required).
 */
export async function fetchFranchisingOrdersPageForAdmin(params: {
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
  forceRefresh?: boolean;
} = {}): Promise<CursorPageResult<FranchisingOrderRecord, QueryDocumentSnapshot<DocumentData>>> {
  const safePageSize = normalizeSafePageSize(params.pageSize, 50, 10, 100);
  if (!isVerifiedAdminEmailForFranchising()) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: false };
  }
  const cursorKey = params.cursorDoc ? params.cursorDoc.id : 'first';
  const cacheKey = `admin:franchisingOrders:size=${safePageSize}:cursor=${cursorKey}`;
  if (!params.forceRefresh) {
    const cached = franchisingAdminOrdersPageCache.get(cacheKey);
    if (cached) return { ...cached, fromCache: true };
  }
  if (isQuotaCircuitOpen()) {
    return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
  }

  return franchisingRequestCoalescer.coalesce(cacheKey, async () => {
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
            !isFreelancingNamespaceDocId(o.orderId) &&
            !isFreelancingNamespaceDocId(o.itemId) &&
            !isFreelancingNamespaceDocId(o.categoryId)
        );
      const result: CursorPageResult<FranchisingOrderRecord, QueryDocumentSnapshot<DocumentData>> = {
        items,
        hasMore,
        nextCursor,
        pageSize: safePageSize,
        fromCache: false,
        quotaBlocked: false,
      };
      franchisingAdminOrdersPageCache.set(cacheKey, result);
      return result;
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        return { items: [], hasMore: false, nextCursor: null, pageSize: safePageSize, fromCache: false, quotaBlocked: true };
      }
      throw err;
    }
  });
}

export function subscribeToAllFranchisingPrivateSecretsForAdmin(
  onData: (secretsByItemId: Record<string, FranchisingPrivateSecret>) => void,
  onError?: (err: Error) => void
): () => void {
  return subscribeToSharedAdminFranchisingPrivateSecretsRaw(
    (rawMap) => {
      const mapped: Record<string, FranchisingPrivateSecret> = {};
      for (const [docId, raw] of Object.entries(rawMap)) {
        if (isFreelancingNamespaceDocId(docId)) continue;
        const secret = mapDocToFranchisingPrivateSecret(docId, raw);
        mapped[secret.itemId] = secret;
      }
      onData(mapped);
    },
    onError
  );
}

// ============================================================================
// ADMIN MUTATIONS (CATEGORIES, INDEPENDENT BANNERS, ITEMS & PRIVATE SECRETS)
// ============================================================================

export async function adminSaveFranchisingCategory(input: {
  categoryId?: string;
  nameBn: string;
  nameEn: string;
  slug?: string;
  description: string;
  orderIndex: number;
  enabled: boolean;
  banner?: FranchisingCategoryBanner | null;
}): Promise<FranchisingCategory> {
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
  const categoryId = input.categoryId || sanitizeFranchisingDocId('frncat', cleanNameEn);
  const slug = sanitizeFranchisingSlug(input.slug || cleanNameEn);
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);

  let existingCreatedAt = nowIso;
  let existingCreatedByEmail = adminEmail;
  if (!isNew) {
    const existingDoc = await confirmFranchisingDocumentSaved(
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

  const payload: FranchisingCategory = {
    categoryId,
    nameBn: cleanNameBn,
    nameEn: cleanNameEn,
    slug,
    description: decodeFranchisingCategoryBannerFromDescription(input.description).cleanDescription
      .trim()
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
    await writeFranchisingRecordDualSchema(
      FRANCHISING_CATEGORIES_COLLECTION,
      categoryId,
      payload as unknown as Record<string, unknown>,
      phase1Payload
    );

    const verified = await confirmFranchisingDocumentSaved(
      FRANCHISING_CATEGORIES_COLLECTION,
      categoryId
    );
    if (!verified) {
      throw new Error('Firestore-এ ক্যাটাগরি সংরক্ষণ নিশ্চিত করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    }

    dispatchFranchisingCatalogSyncEvent();

    await recordAdminAuditLog({
      actionType: isNew ? 'franchising_category_created' : 'franchising_category_updated',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: categoryId,
      summaryBn: `ফ্র্যাঞ্চাইজিং ক্যাটাগরি "${cleanNameBn} (${cleanNameEn})" ${isNew ? 'তৈরি' : 'আপডেট'} করা হয়েছে।`,
      details: { categoryId, enabled: payload.enabled, orderIndex: payload.orderIndex },
    }).catch(() => {});

    return payload;
  } catch (err) {
    return handleFirestoreError(
      err,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${categoryId}`
    );
  }
}

export async function adminSaveFranchisingCategoryBanner(
  category: FranchisingCategory,
  input: {
    enabled: boolean;
    imageUrl: string;
    titleBn?: string;
    titleEn?: string;
    subtitleBn?: string;
    ctaLabelBn?: string;
    actionType?: FranchisingCategoryBannerActionType;
    actionTarget?: string;
    openInNewTab?: boolean;
  }
): Promise<FranchisingCategoryBanner> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const imageUrl = input.imageUrl.trim().slice(0, 900000);
  if (!imageUrl) {
    throw new Error('ক্যাটাগরি ব্যানারের ছবি আপলোড বা ইমেজ URL প্রদান করুন।');
  }

  const actionType: FranchisingCategoryBannerActionType = input.actionType || 'none';
  const actionTarget = (input.actionTarget || '').trim().slice(0, 500);
  if (!isSafeBannerDestinationUrl(actionType, actionTarget)) {
    throw new Error('ব্যানারের ক্লিক লিংক বা গন্তব্য সঠিক ফরম্যাটে নেই।');
  }

  const nowIso = new Date().toISOString();
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  const banner: FranchisingCategoryBanner = {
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

  try {
    await adminSaveFranchisingCategory({
      categoryId: category.categoryId,
      nameBn: category.nameBn,
      nameEn: category.nameEn,
      slug: category.slug,
      description: category.description,
      orderIndex: category.orderIndex,
      enabled: category.enabled,
      banner,
    });

    await recordAdminAuditLog({
      actionType: 'franchising_category_banner_saved',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: category.categoryId,
      summaryBn: `ক্যাটাগরি "${category.nameBn}" এর স্বতন্ত্র ব্যানার ${banner.enabled ? 'চালু ও আপডেট' : 'সংরক্ষণ (Disabled)'} করা হয়েছে।`,
      details: { categoryId: category.categoryId, bannerEnabled: banner.enabled, actionType },
    }).catch(() => {});

    return banner;
  } catch (err) {
    return handleFirestoreError(
      err,
      OperationType.UPDATE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${category.categoryId}`
    );
  }
}

export async function adminToggleFranchisingCategoryBannerEnabled(
  category: FranchisingCategory,
  nextEnabled: boolean
): Promise<void> {
  if (!category.banner?.imageUrl) {
    throw new Error('এই ক্যাটাগরিতে এখনো কোনো ব্যানার সেট করা নেই।');
  }
  await adminSaveFranchisingCategoryBanner(category, {
    ...category.banner,
    enabled: nextEnabled,
  });
}

export async function adminDeleteFranchisingCategoryBanner(
  category: FranchisingCategory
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
        description: decodeFranchisingCategoryBannerFromDescription(category.description).cleanDescription,
        updatedByEmail: adminEmail,
        updatedAt: nowIso,
      });
    } catch {
      await adminSaveFranchisingCategory({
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
    dispatchFranchisingCatalogSyncEvent();
    await recordAdminAuditLog({
      actionType: 'franchising_category_banner_deleted',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: category.categoryId,
      summaryBn: `ক্যাটাগরি "${category.nameBn}" এর ব্যানার মুছে ফেলা হয়েছে।`,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${category.categoryId}`
    );
  }
}

export async function adminToggleFranchisingCategoryEnabled(
  category: FranchisingCategory,
  nextEnabled: boolean
): Promise<void> {
  await adminSaveFranchisingCategory({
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

export async function adminDeleteFranchisingCategory(category: FranchisingCategory): Promise<void> {
  try {
    await deleteDoc(doc(db, FRANCHISING_CATEGORIES_COLLECTION, category.categoryId));
    dispatchFranchisingCatalogSyncEvent();
    await recordAdminAuditLog({
      actionType: 'franchising_category_deleted',
      targetCollection: FRANCHISING_CATEGORIES_COLLECTION,
      targetId: category.categoryId,
      summaryBn: `ফ্র্যাঞ্চাইজিং ক্যাটাগরি "${category.nameBn}" ডিলিট করা হয়েছে।`,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${FRANCHISING_CATEGORIES_COLLECTION}/${category.categoryId}`
    );
  }
}

function sanitizePackageInputs(
  packages: FranchisingPackageOption[] | undefined
): FranchisingPackageOption[] | undefined {
  if (!Array.isArray(packages) || packages.length === 0) return undefined;
  const cleaned: FranchisingPackageOption[] = [];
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
      ...(pkg.durationLabel?.trim() ? { durationLabel: pkg.durationLabel.trim().slice(0, 60) } : {}),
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

const activeItemSaveLocks = new Set<string>();

export async function adminSaveFranchisingItem(input: {
  itemId?: string;
  categoryId: string;
  categoryName: string;
  name: string;
  shortDescription: string;
  description: string;
  imageUrl: string;
  galleryUrls?: string[];
  packages?: FranchisingPackageOption[];
  sellingPriceBdt?: number;
  regularPriceBdt: number;
  resellerPriceBdt: number;
  availabilityStatus: FranchisingItemAvailability;
  enabled: boolean;
  publicationStatus: FranchisingPublicationStatus;
  displayOrder?: number;
  featured?: boolean;
  deliveryNote?: string;
  fulfillmentInstructions?: string;
}): Promise<FranchisingItem> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const cleanCategoryId = input.categoryId.trim();
  if (!cleanCategoryId) {
    throw new Error('অনুগ্রহ করে প্রোডাক্ট বা সার্ভিসের ক্যাটাগরি নির্বাচন করুন।');
  }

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
  const resellerPriceBdt = Number(input.resellerPriceBdt || 0);
  if (!Number.isFinite(resellerPriceBdt) || resellerPriceBdt <= 0) {
    throw new Error('রিসেলার মূল্য ০ টাকার চেয়ে বেশি হতে হবে।');
  }

  const lockKey = input.itemId || `${cleanCategoryId}:${cleanName.toLowerCase()}`;
  if (activeItemSaveLocks.has(lockKey)) {
    throw new Error('এই প্রোডাক্ট/সার্ভিসটি ইতিমধ্যে সংরক্ষণ হচ্ছে। অনুগ্রহ করে অপেক্ষা করুন।');
  }
  activeItemSaveLocks.add(lockKey);

  try {
    // Ensure core category document exists in Firestore if selected
    const coreCat = STARTER_FRANCHISING_CATEGORIES.find((c) => c.categoryId === cleanCategoryId);
    if (coreCat) {
      const existingCat = await confirmFranchisingDocumentSaved(
        FRANCHISING_CATEGORIES_COLLECTION,
        cleanCategoryId
      ).catch(() => null);
      if (!existingCat) {
        await adminSaveFranchisingCategory({
          categoryId: coreCat.categoryId,
          nameBn: coreCat.nameBn,
          nameEn: coreCat.nameEn,
          slug: coreCat.slug,
          description: coreCat.description,
          orderIndex: coreCat.orderIndex,
          enabled: true,
          banner: coreCat.banner,
        }).catch(() => {});
      }
    }

    const cleanGallery = Array.isArray(input.galleryUrls)
      ? input.galleryUrls.map((u) => u.trim().slice(0, 900000)).filter(Boolean).slice(0, 6)
      : [];
    const cleanPackages = sanitizePackageInputs(input.packages);
    const displayOrder = Math.max(0, Math.min(100000, Math.round(Number(input.displayOrder ?? 100))));

    const nowIso = new Date().toISOString();
    const isNew = !input.itemId;
    const itemId = input.itemId || sanitizeFranchisingDocId('frnitem', cleanName);
    const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);

    let existingCreatedAt = nowIso;
    let existingCreatedByUid = user.uid;
    let existingCreatedByEmail = adminEmail;
    if (!isNew) {
      const existingDoc = await confirmFranchisingDocumentSaved(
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

    const resolvedCategoryName =
      input.categoryName.trim().slice(0, 160) ||
      (coreCat ? `${coreCat.nameBn} (${coreCat.nameEn})` : 'Digital Products');

    const payload: FranchisingItem = {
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

    await writeFranchisingRecordDualSchema(
      FRANCHISING_ITEMS_COLLECTION,
      itemId,
      payload as unknown as Record<string, unknown>,
      phase1Payload
    );

    // Do NOT report success until Firestore confirms the write
    const verifiedRaw = await confirmFranchisingDocumentSaved(
      FRANCHISING_ITEMS_COLLECTION,
      itemId
    );
    if (!verifiedRaw) {
      throw new Error(
        'Firestore ডাটাবেসে প্রোডাক্ট/সার্ভিস সংরক্ষণ নিশ্চিত করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    }

    const verifiedItem = mapDocToFranchisingItem(itemId, verifiedRaw);
    dispatchFranchisingCatalogSyncEvent();

    await recordAdminAuditLog({
      actionType: isNew ? 'franchising_item_created' : 'franchising_item_updated',
      targetCollection: FRANCHISING_ITEMS_COLLECTION,
      targetId: itemId,
      summaryBn: `ফ্র্যাঞ্চাইজিং আইটেম "${cleanName}" ${isNew ? 'যোগ' : 'আপডেট'} করা হয়েছে (৳${resellerPriceBdt})।`,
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

    return verifiedItem;
  } catch (err) {
    return handleFirestoreError(
      err,
      !input.itemId ? OperationType.CREATE : OperationType.UPDATE,
      `${FRANCHISING_ITEMS_COLLECTION}/${input.itemId || 'new'}`
    );
  } finally {
    activeItemSaveLocks.delete(lockKey);
  }
}

export async function adminSaveFranchisingPrivateSecret(input: {
  itemId: string;
  purchasePriceBdt: number;
  supplierName?: string;
  supplierCredentialsNote?: string;
  internalFulfillmentNote?: string;
}): Promise<FranchisingPrivateSecret> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অ্যাডমিন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }
  const purchasePriceBdt = Math.max(0, Number(input.purchasePriceBdt || 0));
  if (!Number.isFinite(purchasePriceBdt)) {
    throw new Error('সঠিক ক্রয় মূল্য (Purchase Price) প্রদান করুন।');
  }

  const nowIso = new Date().toISOString();
  const adminEmail = (user.email || BOOTSTRAPPED_OWNER_ADMIN_EMAIL).slice(0, 180);
  const payload: FranchisingPrivateSecret = {
    itemId: input.itemId.trim(),
    purchasePriceBdt: Math.round(purchasePriceBdt * 100) / 100,
    supplierName: (input.supplierName || '').trim().slice(0, 200),
    supplierCredentialsNote: (input.supplierCredentialsNote || '').trim().slice(0, 4000),
    internalFulfillmentNote: (input.internalFulfillmentNote || '').trim().slice(0, 2000),
    updatedByEmail: adminEmail,
    updatedAt: nowIso,
  };

  let savedToFirestore = false;
  try {
    await setDoc(doc(db, FRANCHISING_PRIVATE_SECRETS_COLLECTION, payload.itemId), payload, {
      merge: true,
    });
    savedToFirestore = true;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      // Also try server endpoint fallback
    }
  }

  // Always sync to Admin Server Vault endpoint so it persists even if remote Firestore is on Phase 1 rules
  try {
    const token = await getValidIdTokenSafe(user);
    if (token) {
      const res = await fetch('/api/admin/franchising/private-secrets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        savedToFirestore = true;
      }
    }
  } catch {
    // Non-fatal if Firestore SDK already succeeded
  }

  if (savedToFirestore) {
    dispatchFranchisingCatalogSyncEvent();
    await recordAdminAuditLog({
      actionType: 'franchising_private_secret_updated',
      targetCollection: FRANCHISING_PRIVATE_SECRETS_COLLECTION,
      targetId: payload.itemId,
      summaryBn: `ফ্র্যাঞ্চাইজিং আইটেম #${payload.itemId} এর প্রাইভেট সাপ্লায়ার ও ক্রয় তথ্য আপডেট করা হয়েছে।`,
    }).catch(() => {});
  }

  return payload;
}

async function applyQuickPatchToFranchisingItem(
  item: FranchisingItem,
  patch: Partial<FranchisingItem>
): Promise<FranchisingItem> {
  return await adminSaveFranchisingItem({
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

export async function adminToggleFranchisingItemPublication(
  item: FranchisingItem,
  nextStatus: FranchisingPublicationStatus
): Promise<void> {
  await applyQuickPatchToFranchisingItem(item, { publicationStatus: nextStatus });
}

export async function adminToggleFranchisingItemFeatured(
  item: FranchisingItem,
  nextFeatured: boolean
): Promise<void> {
  await applyQuickPatchToFranchisingItem(item, { featured: nextFeatured });
}

export async function adminUpdateFranchisingItemDisplayOrder(
  item: FranchisingItem,
  nextDisplayOrder: number
): Promise<void> {
  const safeOrder = Math.max(0, Math.min(100000, Math.round(Number(nextDisplayOrder || 0))));
  await applyQuickPatchToFranchisingItem(item, { displayOrder: safeOrder });
}

export async function adminToggleFranchisingItemEnabled(
  item: FranchisingItem,
  nextEnabled: boolean
): Promise<void> {
  await applyQuickPatchToFranchisingItem(item, { enabled: nextEnabled });
}

export async function adminUpdateFranchisingItemAvailability(
  item: FranchisingItem,
  availabilityStatus: FranchisingItemAvailability
): Promise<void> {
  await applyQuickPatchToFranchisingItem(item, { availabilityStatus });
}

export async function adminDeleteFranchisingItem(item: FranchisingItem): Promise<void> {
  try {
    await deleteDoc(doc(db, FRANCHISING_ITEMS_COLLECTION, item.itemId));
    await deleteDoc(doc(db, FRANCHISING_PRIVATE_SECRETS_COLLECTION, item.itemId)).catch(() => {});
    dispatchFranchisingCatalogSyncEvent();
    await recordAdminAuditLog({
      actionType: 'franchising_item_deleted',
      targetCollection: FRANCHISING_ITEMS_COLLECTION,
      targetId: item.itemId,
      summaryBn: `ফ্র্যাঞ্চাইজিং আইটেম "${item.name}" ডিলিট করা হয়েছে।`,
    }).catch(() => {});
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `${FRANCHISING_ITEMS_COLLECTION}/${item.itemId}`
    );
  }
}

// ============================================================================
// SERVER-AUTHORITATIVE ORDER CREATION & STATUS MANAGEMENT
// ============================================================================

export function createFranchisingIdempotencyKey(): string {
  return `FRNID-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`.toUpperCase();
}

export async function submitFranchisingOrder(params: {
  itemId: string;
  packageId?: string;
  paymentMethod?: FranchisingOrderPaymentMethod;
  customerName: string;
  customerPhone: string;
  targetUrlOrAccount: string;
  customerNotes: string;
  paymentReference: string;
  quantity: number;
  idempotencyKey?: string;
}): Promise<FranchisingOrderRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('অর্ডার করতে অনুগ্রহ করে আগে আপনার রিসেলার অ্যাকাউন্টে লগইন করুন।');
  }
  const idToken = await getValidIdTokenSafe(user);
  if (!idToken) {
    throw new Error('আপনার লগইন সেশন পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।');
  }

  const res = await fetch('/api/franchising/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      ...params,
      idempotencyKey: params.idempotencyKey || createFranchisingIdempotencyKey(),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    order?: FranchisingOrderRecord;
    messageBn?: string;
  };

  if (!res.ok || !data.ok || !data.order) {
    throw new Error(
      data.messageBn || 'ফ্র্যাঞ্চাইজিং অর্ডার সম্পন্ন করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
    );
  }

  return data.order;
}

export async function adminUpdateFranchisingOrderStatus(params: {
  orderId: string;
  status: FranchisingOrderStatus | 'refund';
  adminNote: string;
  fulfillmentVerified?: boolean;
  fulfillmentReference?: string;
}): Promise<{
  status: FranchisingOrderStatus;
  adminNote: string;
  fulfillmentVerified?: boolean;
  fulfillmentReference?: string;
  paymentStatus?: FranchisingOrderRecord['paymentStatus'];
  statusHistory?: FranchisingOrderRecord['statusHistory'];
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

  const res = await fetch('/api/admin/franchising/orders/status', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: FranchisingOrderStatus;
    adminNote?: string;
    fulfillmentVerified?: boolean;
    fulfillmentReference?: string;
    paymentStatus?: FranchisingOrderRecord['paymentStatus'];
    statusHistory?: FranchisingOrderRecord['statusHistory'];
    updatedAt?: string;
    errorCode?: string;
    detail?: string;
    messageBn?: string;
  };

  if (!res.ok || !data.ok) {
    console.error('[adminUpdateFranchisingOrderStatus] Status update failed:', {
      orderId: params.orderId,
      requestedStatus: params.status,
      httpStatus: res.status,
      errorCode: data.errorCode,
      detail: data.detail,
      messageBn: data.messageBn,
    });
    throw new Error(data.messageBn || 'অর্ডার স্ট্যাটাস আপডেট করতে ব্যর্থ হয়েছে।');
  }

  return {
    status: data.status || (params.status === 'refund' ? 'cancelled' : params.status),
    adminNote: data.adminNote ?? params.adminNote,
    fulfillmentVerified: data.fulfillmentVerified,
    fulfillmentReference: data.fulfillmentReference,
    paymentStatus: data.paymentStatus,
    statusHistory: Array.isArray(data.statusHistory) ? data.statusHistory : undefined,
    messageBn: data.messageBn,
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

// ============================================================================
// ADMIN-TRIGGERED STARTER CATALOG SEEDER (NON-DESTRUCTIVE, 4 CORE CATEGORIES)
// ============================================================================

export const STARTER_FRANCHISING_ITEMS: Array<{
  itemId: string;
  categoryId: string;
  categoryName: string;
  name: string;
  shortDescription: string;
  description: string;
  regularPriceBdt: number;
  resellerPriceBdt: number;
  displayOrder: number;
  featured: boolean;
  deliveryNote: string;
  fulfillmentInstructions: string;
  packages?: FranchisingPackageOption[];
}> = [
  {
    itemId: 'frn-canva-pro-subscription',
    categoryId: 'cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Canva Pro Team Access',
    shortDescription: 'নিজস্ব ইমেইলে অফিসিয়াল Canva Pro ডিজাইন ফিচার ও টেমপ্লেট অ্যাক্টিভেশন।',
    description:
      'প্রফেশনাল পোস্টার, ব্যানার, লোগো ও প্রোডাক্ট থাম্বনেইল তৈরির জন্য Canva Pro প্রিমিয়াম অ্যাক্সেস। ব্র্যান্ড কিট, ব্যাকগ্রাউন্ড রিমুভার ও সকল প্রিমিয়াম টেমপ্লেট আনলক থাকবে।',
    regularPriceBdt: 499,
    resellerPriceBdt: 199,
    displayOrder: 1,
    featured: true,
    deliveryNote: 'গ্রাহকের সক্রিয় ইমেইল ঠিকানা দিলে ইনভাইটেশন পাঠানো হবে।',
    fulfillmentInstructions: 'ইমেইল ইনভাইট গ্রহণের সাথে সাথে প্রিমিয়াম ফিচার চালু হবে (সাপোর্ট: ২৪ ঘণ্টা)।',
    packages: [
      {
        packageId: 'pkg-1m',
        label: '১ মাস মেয়াদ (Monthly)',
        durationLabel: '30 Days',
        regularPriceBdt: 250,
        sellingPriceBdt: 200,
        resellerPriceBdt: 99,
        enabled: true,
      },
      {
        packageId: 'pkg-1y',
        label: '১ বছর মেয়াদ (Annual Pro)',
        durationLabel: '365 Days',
        regularPriceBdt: 499,
        sellingPriceBdt: 450,
        resellerPriceBdt: 199,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-google-gemini-pro',
    categoryId: 'cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Google Gemini Advanced / Pro Access',
    shortDescription: 'উন্নত AI রিসার্চ, কনটেন্ট ও প্রোডাক্টিভিটি সাবস্ক্রিপশন।',
    description:
      'ব্যবসা, কনটেন্ট মার্কেটিং ও দৈনন্দিন কাজের জন্য Google Gemini Pro সাবস্ক্রিপশন সহায়তা। দীর্ঘ কনটেক্সট, দ্রুত উত্তর এবং ডকুমেন্ট বিশ্লেষণ সুবিধা।',
    regularPriceBdt: 2200,
    resellerPriceBdt: 1450,
    displayOrder: 2,
    featured: true,
    deliveryNote: 'প্রয়োজনীয় ইমেইল ও নির্দেশনা উল্লেখ করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০-৯০ মিনিটের মধ্যে অ্যাক্টিভেশন গাইড পাঠানো হবে।',
    packages: [
      {
        packageId: 'pkg-1m',
        label: '১ মাস সাবস্ক্রিপশন',
        durationLabel: '1 Month',
        regularPriceBdt: 2200,
        sellingPriceBdt: 1950,
        resellerPriceBdt: 1450,
        enabled: true,
      },
      {
        packageId: 'pkg-3m',
        label: '৩ মাস প্রো বান্ডেল',
        durationLabel: '3 Months',
        regularPriceBdt: 6200,
        sellingPriceBdt: 5400,
        resellerPriceBdt: 4100,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-chatgpt-plus-sub',
    categoryId: 'cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'ChatGPT Plus Subscription',
    shortDescription: 'কাস্টম মার্কেটিং, কপি-রাইটিং ও অটোমেশনের জন্য ChatGPT Plus।',
    description:
      'ড্রপশিপিং প্রোডাক্ট ডিসক্রিপশন, অ্যাড কপি ও বিজনেস অ্যানালাইসিসের জন্য ChatGPT Plus প্যাকেজ।',
    regularPriceBdt: 2500,
    resellerPriceBdt: 1850,
    displayOrder: 3,
    featured: true,
    deliveryNote: 'ডেলিভারি ইমেইল বা অ্যাকাউন্ট নির্দেশনা অর্ডারে যুক্ত করুন।',
    fulfillmentInstructions: 'প্রাইভেট/শেয়ার্ড অপশন অনুযায়ী নির্ধারিত সময়ের মধ্যে অ্যাক্সেস দেওয়া হবে।',
    packages: [
      {
        packageId: 'pkg-shared-1m',
        label: '১ মাস শেয়ার্ড প্লাস (Shared)',
        durationLabel: '1 Month',
        regularPriceBdt: 950,
        sellingPriceBdt: 800,
        resellerPriceBdt: 550,
        enabled: true,
      },
      {
        packageId: 'pkg-personal-1m',
        label: '১ মাস পার্সোনাল প্লাস (Personal)',
        durationLabel: '1 Month',
        regularPriceBdt: 2500,
        sellingPriceBdt: 2250,
        resellerPriceBdt: 1850,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-claude-pro-sub',
    categoryId: 'cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'Claude Pro AI Access (মাসিক)',
    shortDescription: 'উন্নত রাইটিং, কোডিং ও প্রফেশনাল অ্যাসিস্ট্যান্সের জন্য Claude Pro।',
    description:
      'দীর্ঘ কনটেন্ট, প্রফেশনাল ইমেইল ও কোডিং সহায়তার জন্য নির্ভরযোগ্য Claude Pro সাবস্ক্রিপশন।',
    regularPriceBdt: 2600,
    resellerPriceBdt: 1950,
    displayOrder: 4,
    featured: false,
    deliveryNote: 'গ্রাহকের ইমেইল বা যোগাযোগ নম্বর উল্লেখ করুন।',
    fulfillmentInstructions: 'সাপোর্ট টিম সরাসরি অর্ডার কনফার্মেশনের পর লগইন/ইনভাইট নির্দেশনা পাঠাবে।',
  },
  {
    itemId: 'frn-fb-page-followers',
    categoryId: 'cat-social-media-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং সার্ভিসেস (Social Media Marketing Services)',
    name: 'Facebook Page Followers ও Page Likes প্যাকেজ',
    shortDescription: 'আপনার বিজনেস ফেসবুক পেইজের বিশ্বাসযোগ্যতা ও ফলোয়ার বৃদ্ধির সার্ভিস।',
    description:
      'নতুন বা চলমান ই-কমার্স পেইজের গ্রহণযোগ্যতা বাড়াতে নিরাপদ ও ধাপে ধাপে Facebook Page Followers এবং Likes বৃদ্ধি সার্ভিস।',
    regularPriceBdt: 650,
    resellerPriceBdt: 420,
    displayOrder: 5,
    featured: true,
    deliveryNote: 'আপনার Facebook পেইজের সঠিক পাবলিক লিংক দিন (পাসওয়ার্ড প্রয়োজন নেই)।',
    fulfillmentInstructions: 'কোনো পাসওয়ার্ড বা অ্যাডমিন অ্যাক্সেসের প্রয়োজন নেই; ২৪-৭২ ঘণ্টার মধ্যে ডেলিভারি শুরু হয়।',
    packages: [
      {
        packageId: 'pkg-1k',
        label: '১,০০০ পেইজ ফলোয়ার (1K Followers)',
        durationLabel: '24-48h Start',
        regularPriceBdt: 650,
        sellingPriceBdt: 550,
        resellerPriceBdt: 420,
        enabled: true,
      },
      {
        packageId: 'pkg-5k',
        label: '৫,০০০ পেইজ ফলোয়ার (5K Followers)',
        durationLabel: 'Gradual Safe',
        regularPriceBdt: 2800,
        sellingPriceBdt: 2300,
        resellerPriceBdt: 1850,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-social-engagement-boost',
    categoryId: 'cat-social-media-services',
    categoryName: 'সোশ্যাল মিডিয়া মার্কেটিং সার্ভিসেস (Social Media Marketing Services)',
    name: 'Instagram & YouTube Growth Bundle',
    shortDescription: 'Instagram Followers, YouTube Subscribers ও Video Views গ্রোথ প্যাকেজ।',
    description:
      'ইনস্টাগ্রাম অ্যাকাউন্ট ফলোয়ার এবং ইউটিউব চ্যানেলের সাবস্ক্রাইবার ও ভিউ বৃদ্ধির জন্য নির্ভরযোগ্য SMM সার্ভিস প্যাকেজ।',
    regularPriceBdt: 800,
    resellerPriceBdt: 520,
    displayOrder: 6,
    featured: false,
    deliveryNote: 'টার্গেট প্রোফাইল, ভিডিও বা চ্যানেল লিংক প্রদান করুন।',
    fulfillmentInstructions: 'সার্ভিস চলাকালীন প্রোফাইল/চ্যানেল পাবলিক রাখুন।',
    packages: [
      {
        packageId: 'pkg-ig-1k',
        label: '১,০০০ Instagram Followers',
        durationLabel: '1-3 Days',
        regularPriceBdt: 800,
        sellingPriceBdt: 680,
        resellerPriceBdt: 520,
        enabled: true,
      },
      {
        packageId: 'pkg-yt-views-2k',
        label: '২,০০০ YouTube Views',
        durationLabel: '2-4 Days',
        regularPriceBdt: 950,
        sellingPriceBdt: 780,
        resellerPriceBdt: 590,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-fb-page-full-design',
    categoryId: 'cat-page-design-services',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design and Creative Services)',
    name: 'Complete Facebook Page Design & Logo Branding',
    shortDescription: 'প্রফেশনাল ফেসবুক বিজনেস পেইজ সেটআপ, Logo Design, বায়ো ও ব্র্যান্ড লুক।',
    description:
      'একটি নতুন ড্রপশিপিং বা অনলাইন বিজনেস পেইজকে সম্পূর্ণ প্রফেশনালভাবে সাজানোর পূর্ণাঙ্গ সার্ভিস — কাস্টম লোগো, কভার, CTA বাটন, অটো-রিপ্লাই ও ক্যাটাগরি সেটআপসহ।',
    regularPriceBdt: 1500,
    resellerPriceBdt: 950,
    displayOrder: 7,
    featured: true,
    deliveryNote: 'পেইজের নাম, ব্যবসার ধরন ও পছন্দসই রঙ নোট করুন।',
    fulfillmentInstructions: 'ডিজাইন রিভিশন সহ ৪৮ ঘণ্টার মধ্যে সোর্স ফাইল ও চূড়ান্ত ডেলিভারি প্রদান করা হবে।',
  },
  {
    itemId: 'frn-page-cover-profile-design',
    categoryId: 'cat-page-design-services',
    categoryName: 'পেইজ ডিজাইন ও ক্রিয়েটিভ সার্ভিসেস (Page Design and Creative Services)',
    name: 'Page Cover, Social Post & Business Banner Design',
    shortDescription: 'কাস্টম হাই-রেজোলিউশন FB Cover, Social Media Post ও Business Banner ডিজাইন।',
    description:
      'মোবাইল ও ডেস্কটপ উভয় স্ক্রিনে পারফেক্ট দেখায় এমন Facebook Page Cover Design, প্রোমোশনাল সোশ্যাল মিডিয়া পোস্ট ও বিজনেস ব্যানার ডিজাইন প্যাকেজ।',
    regularPriceBdt: 750,
    resellerPriceBdt: 450,
    displayOrder: 8,
    featured: false,
    deliveryNote: 'ব্র্যান্ড নাম, স্লোগান ও লোগোর তথ্য নোট করুন।',
    fulfillmentInstructions: 'হাই-রেজোলিউশন PNG ও প্রিন্ট-রেডি ফাইল প্রদান করা হবে।',
    packages: [
      {
        packageId: 'pkg-cover-only',
        label: 'Facebook Cover + Profile Design',
        durationLabel: '24 Hours',
        regularPriceBdt: 750,
        sellingPriceBdt: 600,
        resellerPriceBdt: 450,
        enabled: true,
      },
      {
        packageId: 'pkg-social-pack-5',
        label: '৫টি প্রোমোশনাল পোস্ট + ব্যানার বান্ডেল',
        durationLabel: '48 Hours',
        regularPriceBdt: 1800,
        sellingPriceBdt: 1450,
        resellerPriceBdt: 1090,
        enabled: true,
      },
    ],
  },
  {
    itemId: 'frn-ecommerce-pixel-setup',
    categoryId: 'cat-other-digital-services',
    categoryName: 'অন্যান্য ডিজিটাল সার্ভিস (Other Digital Services)',
    name: 'Facebook Pixel, Domain Verify & Ad Account Setup',
    shortDescription: 'ই-কমার্স ও ড্রপশিপিং পেইজের জন্য প্রফেশনাল ডোমেইন ভেরিফিকেশন ও পিক্সেল সেটআপ।',
    description:
      'আপনার অনলাইন স্টোরের কনভার্সন ট্র্যাকিং, Meta Pixel সেটআপ এবং ডোমেইন ভেরিফিকেশন টেকনিক্যাল সার্ভিস।',
    regularPriceBdt: 1800,
    resellerPriceBdt: 1150,
    displayOrder: 9,
    featured: false,
    deliveryNote: 'আপনার বিজনেস ম্যানেজার বা স্টোরের প্রয়োজনীয় তথ্য উল্লেখ করুন।',
    fulfillmentInstructions: 'টেকনিক্যাল টিম AnyDesk বা গাইডেন্সের মাধ্যমে ২৪ ঘণ্টার মধ্যে সেটআপ সম্পন্ন করবে।',
  },
];

export async function adminSeedStarterFranchisingCatalog(): Promise<{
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

    for (const cat of STARTER_FRANCHISING_CATEGORIES) {
      if (existingCatIds.has(cat.categoryId)) continue;
      await adminSaveFranchisingCategory({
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

    for (const item of STARTER_FRANCHISING_ITEMS) {
      if (existingItemIds.has(item.itemId)) continue;
      await adminSaveFranchisingItem({
        itemId: item.itemId,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        name: item.name,
        shortDescription: item.shortDescription,
        description: item.description,
        imageUrl: '',
        regularPriceBdt: item.regularPriceBdt,
        sellingPriceBdt: item.regularPriceBdt,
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

    dispatchFranchisingCatalogSyncEvent();

    await recordAdminAuditLog({
      actionType: 'franchising_starter_catalog_seeded',
      targetCollection: FRANCHISING_ITEMS_COLLECTION,
      targetId: 'starter-seed',
      summaryBn: `ফ্র্যাঞ্চাইজিং স্টার্টার ক্যাটালগ লোড সম্পন্ন: নতুন ক্যাটাগরি ${categoriesCreated}টি, নতুন সার্ভিস/প্রোডাক্ট ${itemsCreated}টি।`,
    }).catch(() => {});

    return { categoriesCreated, itemsCreated };
  } catch (err) {
    return handleFirestoreError(
      err,
      OperationType.WRITE,
      FRANCHISING_ITEMS_COLLECTION
    );
  }
}

/**
 * Automated Verification Suite for Global Favourite System
 * Verifies:
 *  - Multi-section resolution (Dropshipping products, Freelancing Hub digital products/services, Franchising)
 *  - Legacy { productId, addedAt } backward compatibility & newest-first ordering
 *  - Filtering of unpublished/draft items
 *  - Strict per-user UID isolation in local cache helpers & Firestore security rules
 *  - Complete UI wiring across all platform catalog & service sections
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Provide lightweight global localStorage mock before importing favoritesService
const storageMap = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  get length() {
    return storageMap.size;
  },
  clear() {
    storageMap.clear();
  },
  getItem(key: string) {
    return storageMap.has(key) ? storageMap.get(key)! : null;
  },
  key(index: number) {
    return Array.from(storageMap.keys())[index] ?? null;
  },
  removeItem(key: string) {
    storageMap.delete(key);
  },
  setItem(key: string, value: string) {
    storageMap.set(key, String(value));
  },
};

import {
  getCachedFavoriteRecords,
  getCachedFavorites,
  resolveGlobalFavorites,
  setCachedFavoriteRecords,
  setCachedFavorites,
} from '../src/services/favoritesService';
import type {
  FranchisingItem,
  FreelancingItem,
  ProductItem,
} from '../src/types/commerce';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function readFileSafe(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

function makeProduct(overrides: Partial<ProductItem>): ProductItem {
  return {
    id: 'prod-1',
    name: 'Test Dropshipping Product',
    category: 'Fashion',
    sku: 'SKU-1',
    resellerBasePriceBdt: 450,
    suggestedCustomerPriceBdt: 650,
    profitMarginBdt: 200,
    mainImage: 'https://example.com/prod-1.jpg',
    additionalImages: [],
    shortDescription: 'Short desc',
    fullDescription: 'Full desc',
    stockStatus: 'in_stock',
    stockQuantity: 10,
    publicationStatus: 'published',
    featured: false,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  } as ProductItem;
}

function makeFreelancingItem(overrides: Partial<FreelancingItem>): FreelancingItem {
  return {
    itemId: 'flcitem-ai-pro',
    categoryId: 'digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্ট',
    name: 'GOOGLE AI PRO + 18 Months personal',
    shortDescription: 'AI Pro subscription',
    description: 'Full details',
    imageUrl: 'https://example.com/ai-pro.jpg',
    galleryUrls: [],
    resellerPriceBdt: 1350,
    regularPriceBdt: 1800,
    packages: [
      {
        packageId: 'pkg-1',
        label: '18 Months Personal',
        resellerPriceBdt: 1350,
        regularPriceBdt: 1800,
        durationLabel: '৫-৩০ মিনিট',
        enabled: true,
      },
    ],
    featured: true,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'published',
    displayOrder: 1,
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function makeFranchisingItem(overrides: Partial<FranchisingItem>): FranchisingItem {
  return {
    itemId: 'frn-item-1',
    categoryId: 'franchising',
    categoryName: 'ফ্র্যাঞ্চাইজিং',
    name: 'Franchise Starter Kit',
    shortDescription: 'Starter',
    description: 'Full details',
    imageUrl: 'https://example.com/frn-1.jpg',
    galleryUrls: [],
    resellerPriceBdt: 5000,
    regularPriceBdt: 6000,
    packages: [],
    featured: false,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'published',
    displayOrder: 1,
    createdByUid: 'admin-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function runUnitAndIsolationTests(): void {
  const products: ProductItem[] = [
    makeProduct({ id: 'prod-active-1', name: 'Panjabi Collection' }),
    makeProduct({
      id: 'prod-draft-hidden',
      name: 'Hidden Draft Product',
      publicationStatus: 'draft',
    }),
    makeProduct({
      id: 'prod-out-of-stock',
      name: 'Out Of Stock Bag',
      stockStatus: 'out_of_stock',
      stockQuantity: 0,
    }),
  ];

  const freelancingItems: FreelancingItem[] = [
    makeFreelancingItem({ itemId: 'flcitem-ai-pro', name: 'GOOGLE AI PRO + 18 Months' }),
    makeFreelancingItem({
      itemId: 'flc-canva-pro',
      name: 'Canva Pro Team Access',
      resellerPriceBdt: 250,
      packages: [],
    }),
    makeFreelancingItem({
      itemId: 'flcitem-draft',
      name: 'Unpublished Digital Tool',
      publicationStatus: 'draft',
    }),
  ];

  const franchisingItems: FranchisingItem[] = [
    makeFranchisingItem({ itemId: 'frn-item-1', name: 'District Franchise Hub' }),
  ];

  // 1. Unified resolution & newest-first ordering across all sources
  const resolved = resolveGlobalFavorites({
    favoriteRecords: [
      {
        productId: 'flcitem-ai-pro',
        itemType: 'freelancing',
        addedAtMs: 3000,
      },
      {
        productId: 'prod-active-1',
        itemType: 'product',
        addedAtMs: 2000,
      },
      {
        productId: 'frn-item-1',
        itemType: 'franchising',
        addedAtMs: 1000,
      },
      {
        productId: 'flcitem-draft',
        itemType: 'freelancing',
        addedAtMs: 500,
      },
      {
        productId: 'prod-draft-hidden',
        itemType: 'product',
        addedAtMs: 400,
      },
    ],
    products,
    freelancingItems,
    franchisingItems,
  });

  assert.equal(resolved.length, 3, 'Draft/unpublished items must be excluded');
  assert.equal(resolved[0].id, 'flcitem-ai-pro');
  assert.equal(resolved[0].source, 'freelancing');
  assert.equal(resolved[0].priceBdt, 1350);
  assert.equal(resolved[1].id, 'prod-active-1');
  assert.equal(resolved[1].source, 'product');
  assert.equal(resolved[2].id, 'frn-item-1');
  assert.equal(resolved[2].source, 'franchising');

  // 2. Backwards compatibility with legacy favoriteIds (no itemType metadata)
  const legacyResolved = resolveGlobalFavorites({
    favoriteIds: ['flc-canva-pro', 'prod-out-of-stock'],
    products,
    freelancingItems,
    franchisingItems,
  });
  assert.equal(legacyResolved.length, 2);
  assert.equal(legacyResolved[0].source, 'freelancing');
  assert.equal(legacyResolved[0].priceBdt, 250);
  assert.equal(legacyResolved[1].source, 'product');
  assert.equal(legacyResolved[1].isAvailable, false);

  // 3. Strict per-user UID isolation in local caches
  storageMap.clear();
  setCachedFavoriteRecords('user-uid-alpha', [
    { productId: 'flcitem-ai-pro', itemType: 'freelancing', addedAtMs: 100 },
  ]);
  setCachedFavorites('user-uid-beta', ['prod-active-1']);

  const alphaRecords = getCachedFavoriteRecords('user-uid-alpha');
  const betaRecords = getCachedFavoriteRecords('user-uid-beta');
  const gammaFavorites = getCachedFavorites('user-uid-gamma');

  assert.deepEqual(
    alphaRecords.map((r) => r.productId),
    ['flcitem-ai-pro'],
    'User A must only see User A favorites'
  );
  assert.deepEqual(
    betaRecords.map((r) => r.productId),
    ['prod-active-1'],
    'User B must only see User B favorites (legacy fallback works too)'
  );
  assert.deepEqual(gammaFavorites, [], 'New User C must start with empty favorites');
}

function runRulesAndUiWiringChecks(): void {
  const rules = readFileSafe('firestore.rules');
  assert.ok(
    rules.includes('match /favorites/{productId}') &&
      rules.includes('allow read, write: if isSignedIn() && (request.auth.uid == userId || isAdmin());'),
    'Firestore rules must enforce strict UID ownership on /users/{userId}/favorites/{productId}'
  );

  const drawer = readFileSafe('src/components/layout/HamburgerDrawer.tsx');
  assert.ok(
    drawer.includes("path: '/favorites'") && drawer.includes('favoritesCount'),
    'HamburgerDrawer must keep the central /favorites entry and favoritesCount badge'
  );

  const appTsx = readFileSafe('src/App.tsx');
  const requiredAppWirings = [
    'subscribeToUserFavoriteRecords',
    'subscribeToPublishedFreelancingItems',
    'subscribeToPublishedFranchisingItems',
    'handleToggleFavoriteFreelancing',
    'handleToggleFavoriteFranchising',
    'resolvedFavoritesCount',
    '<NewProductsView',
    '<BoostingProductsView',
    '<SearchProductsView',
    '<TopSellingView',
    '<CustomizableProductsView',
    '<StockOutView',
    '<FreelancingView',
    '<FranchisingView',
    '<FavoritesView',
  ];
  for (const symbol of requiredAppWirings) {
    assert.ok(appTsx.includes(symbol), `App.tsx missing global favorites wiring: ${symbol}`);
  }

  const requiredViews: Array<[string, string[]]> = [
    ['src/components/views/FreelancingView.tsx', ['Heart', 'handleToggleFavoriteItem', 'favoriteIds.includes']],
    ['src/components/freelancing/FreelancingProductDetailsPage.tsx', ['Heart', 'onToggleFavorite', 'isFavorite']],
    ['src/components/views/FranchisingView.tsx', ['Heart', 'onToggleFavoriteItem', 'favoriteProductIds']],
    ['src/components/views/NewProductsView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/BoostingProductsView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/TopSellingView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/SearchProductsView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/StockOutView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/CustomizableProductsView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/PhasePlaceholderView.tsx', ['Heart', 'onToggleFavorite', 'favoriteProductIds']],
    ['src/components/views/FavoritesView.tsx', ['resolveGlobalFavorites', 'onSelectFreelancingDetails', 'onSelectFreelancingOrder']],
  ];

  for (const [relPath, markers] of requiredViews) {
    const content = readFileSafe(relPath);
    for (const marker of markers) {
      assert.ok(content.includes(marker), `${relPath} missing marker: ${marker}`);
    }
  }
}

function main(): void {
  runUnitAndIsolationTests();
  runRulesAndUiWiringChecks();
  console.log('[PASS] All Global Favourite System unit, isolation, rules & UI wiring checks passed.');
}

main();

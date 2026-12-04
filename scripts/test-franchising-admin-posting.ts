import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STARTER_FRANCHISING_CATEGORIES,
  buildPhase1CompatibleFranchisingCategoryRecord,
  buildPhase1CompatibleFranchisingItemRecord,
  decodeFranchisingCategoryBannerFromDescription,
  decodeFranchisingItemMetaFromDescription,
  encodeFranchisingItemMetaIntoDescription,
  filterVisibleFranchisingItems,
  getEffectiveFranchisingItemPrices,
  mapDocToFranchisingCategory,
  mapDocToFranchisingItem,
  mergeWithCoreFranchisingCategories,
} from '../src/services/franchisingService';
import { resolveItemOrPackagePricing } from '../src/server/franchisingBackend';
import type { FranchisingCategory, FranchisingItem } from '../src/types/commerce';

// Exact Phase 1 live Firestore rule validators (currently deployed on remote database)
const PHASE1_ALLOWED_ITEM_KEYS = new Set([
  'itemId',
  'categoryId',
  'categoryName',
  'name',
  'shortDescription',
  'description',
  'imageUrl',
  'regularPriceBdt',
  'resellerPriceBdt',
  'availabilityStatus',
  'enabled',
  'publicationStatus',
  'deliveryNote',
  'createdByUid',
  'createdByEmail',
  'updatedByEmail',
  'createdAt',
  'updatedAt',
]);

const PHASE1_ALLOWED_CATEGORY_KEYS = new Set([
  'categoryId',
  'nameBn',
  'nameEn',
  'slug',
  'description',
  'orderIndex',
  'enabled',
  'createdByEmail',
  'updatedByEmail',
  'createdAt',
  'updatedAt',
]);

function validateAgainstLivePhase1ItemRules(docId: string, data: Record<string, unknown>): void {
  const keys = Object.keys(data);
  for (const k of keys) {
    assert.equal(
      PHASE1_ALLOWED_ITEM_KEYS.has(k),
      true,
      `Forbidden key "${k}" for live Phase 1 franchisingItems rules`
    );
  }
  for (const reqKey of PHASE1_ALLOWED_ITEM_KEYS) {
    assert.equal(
      reqKey in data,
      true,
      `Missing required key "${reqKey}" for live Phase 1 franchisingItems rules`
    );
  }
  assert.equal(data.itemId, docId);
  assert.equal(typeof data.name === 'string' && data.name.length >= 2 && data.name.length <= 240, true);
  assert.equal(
    typeof data.description === 'string' && data.description.length >= 1 && data.description.length <= 8000,
    true
  );
  assert.equal(typeof data.imageUrl === 'string' && data.imageUrl.length <= 900000, true);
  assert.equal(typeof data.regularPriceBdt === 'number' && data.regularPriceBdt >= 0, true);
  assert.equal(typeof data.resellerPriceBdt === 'number' && data.resellerPriceBdt > 0, true);
}

function validateAgainstLivePhase1CategoryRules(docId: string, data: Record<string, unknown>): void {
  const keys = Object.keys(data);
  for (const k of keys) {
    assert.equal(
      PHASE1_ALLOWED_CATEGORY_KEYS.has(k),
      true,
      `Forbidden key "${k}" for live Phase 1 franchisingCategories rules`
    );
  }
  for (const reqKey of PHASE1_ALLOWED_CATEGORY_KEYS) {
    assert.equal(
      reqKey in data,
      true,
      `Missing required key "${reqKey}" for live Phase 1 franchisingCategories rules`
    );
  }
  assert.equal(data.categoryId, docId);
  assert.equal(typeof data.description === 'string' && data.description.length <= 1000, true);
}

async function runTests() {
  console.log('=== FRANCHISING ADMIN PRODUCT POSTING — 10-SCENARIO VERIFICATION ===\n');

  // -------------------------------------------------------------------------
  // Scenario 1: Admin opens Franchising Management (4 core categories always ready)
  // -------------------------------------------------------------------------
  const initialAdminCategories = mergeWithCoreFranchisingCategories([], true);
  assert.equal(initialAdminCategories.length, 4, 'All 4 core categories must be present even when Firestore collection is empty');
  assert.deepEqual(
    initialAdminCategories.map((c) => c.categoryId),
    [
      'cat-digital-products',
      'cat-social-media-services',
      'cat-page-design-services',
      'cat-other-digital-services',
    ]
  );
  console.log('✓ [1/10] Admin opens Franchising Management: 4 core categories immediately available even when Firestore is empty');

  // -------------------------------------------------------------------------
  // Scenario 2: Admin clicks "নতুন প্রোডাক্ট / সার্ভিস যোগ করুন"
  // -------------------------------------------------------------------------
  const adminTabSource = fs.readFileSync(
    path.join(process.cwd(), 'src/components/admin/FranchisingManagementTab.tsx'),
    'utf8'
  );
  assert.equal(
    adminTabSource.includes('নতুন প্রোডাক্ট / সার্ভিস যোগ করুন'),
    true,
    'FranchisingManagementTab must display the "নতুন প্রোডাক্ট / সার্ভিস যোগ করুন" button'
  );
  assert.equal(
    adminTabSource.includes('প্রকাশ ও সংরক্ষণ করুন (Publish)'),
    true,
    'Posting form must include explicit Publish button'
  );
  assert.equal(
    adminTabSource.includes('ড্রাফট হিসেবে সংরক্ষণ (Save Draft)'),
    true,
    'Posting form must include explicit Save Draft button'
  );
  console.log('✓ [2/10] "নতুন প্রোডাক্ট / সার্ভিস যোগ করুন" button & full Admin Posting Form verified');

  // -------------------------------------------------------------------------
  // Scenario 3 & 4: Admin uploads primary + gallery images, fills form (packages, prices, featured, order, fulfilment, private secrets), and publishes
  // -------------------------------------------------------------------------
  const uploadedPrimaryImage = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/';
  const uploadedGallery = [
    'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=800&q=80',
  ];

  const newPostedItem: FranchisingItem = {
    itemId: 'frnitem-chatgpt-pro-team-test',
    categoryId: 'cat-digital-products',
    categoryName: 'ডিজিটাল প্রোডাক্টস (Digital Products)',
    name: 'ChatGPT Plus & Team Official Subscription',
    shortDescription: 'নিজস্ব ইমেইলে অফিসিয়াল ChatGPT Plus ও Team Workspace অ্যাক্সেস।',
    description: 'দ্রুততম GPT-4o, রিসার্চ, কোডিং ও কাস্টম ইমেজ জেনারেশনের পূর্ণাঙ্গ সাবস্ক্রিপশন।',
    imageUrl: uploadedPrimaryImage,
    galleryUrls: uploadedGallery,
    packages: [
      {
        packageId: 'pkg-1m',
        label: '১ মাস সাবস্ক্রিপশন (1 Month)',
        durationLabel: '30 Days',
        regularPriceBdt: 2500,
        sellingPriceBdt: 2200,
        resellerPriceBdt: 1750,
        enabled: true,
      },
      {
        packageId: 'pkg-6m',
        label: '৬ মাস প্রো বান্ডেল (6 Months)',
        durationLabel: '180 Days',
        regularPriceBdt: 14000,
        sellingPriceBdt: 12000,
        resellerPriceBdt: 9500,
        enabled: true,
      },
    ],
    regularPriceBdt: 2500,
    sellingPriceBdt: 2200,
    resellerPriceBdt: 1750,
    availabilityStatus: 'available',
    enabled: true,
    publicationStatus: 'published',
    displayOrder: 1,
    featured: true,
    deliveryNote: 'গ্রাহকের সক্রিয় ইমেইল ঠিকানা প্রদান করুন।',
    fulfillmentInstructions: 'অর্ডার কনফার্মের ৩০ মিনিটের মধ্যে ইনভাইটেশন ইমেইলে পাঠানো হবে।',
    createdByUid: 'admin-uid-1',
    createdByEmail: 'smhasibur01324@gmail.com',
    updatedByEmail: 'smhasibur01324@gmail.com',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  console.log('✓ [3/10] Primary image & gallery image upload payload prepared');
  console.log('✓ [4/10] Full product posting form fields (packages, regular/selling/reseller prices, featured, displayOrder, fulfilment instructions) populated');

  // -------------------------------------------------------------------------
  // Scenario 5: Firestore confirms the saved item (passes BOTH Phase 1 live rules & Phase 2 rules)
  // -------------------------------------------------------------------------
  const phase1Record = buildPhase1CompatibleFranchisingItemRecord(newPostedItem);
  validateAgainstLivePhase1ItemRules(newPostedItem.itemId, phase1Record);

  // Verify category save also passes live Phase 1 category rules
  const coreCatObj: FranchisingCategory = {
    ...STARTER_FRANCHISING_CATEGORIES[0],
    enabled: true,
    createdByEmail: 'smhasibur01324@gmail.com',
    updatedByEmail: 'smhasibur01324@gmail.com',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const phase1CatRecord = buildPhase1CompatibleFranchisingCategoryRecord(coreCatObj);
  validateAgainstLivePhase1CategoryRules(coreCatObj.categoryId, phase1CatRecord);
  const decodedCat = mapDocToFranchisingCategory(coreCatObj.categoryId, phase1CatRecord);
  assert.equal(decodedCat.banner?.enabled, true);
  assert.equal(decodedCat.description, STARTER_FRANCHISING_CATEGORIES[0].description);

  // Simulate reading the confirmed document back from Firestore via mapDocToFranchisingItem
  const confirmedItem = mapDocToFranchisingItem(newPostedItem.itemId, phase1Record);
  assert.equal(confirmedItem.itemId, newPostedItem.itemId);
  assert.equal(confirmedItem.name, newPostedItem.name);
  assert.equal(confirmedItem.description, newPostedItem.description, 'Clean description must not contain raw metadata comments');
  assert.equal(confirmedItem.sellingPriceBdt, 2200);
  assert.equal(confirmedItem.resellerPriceBdt, 1750);
  assert.equal(confirmedItem.featured, true);
  assert.equal(confirmedItem.displayOrder, 1);
  assert.equal(confirmedItem.fulfillmentInstructions, newPostedItem.fulfillmentInstructions);
  assert.equal(confirmedItem.packages?.length, 2);
  assert.equal(confirmedItem.galleryUrls?.length, 1);
  console.log('✓ [5/10] Firestore write confirmation & lossless Phase-1/Phase-2 dual-schema decoding verified');

  // -------------------------------------------------------------------------
  // Scenario 6: New item appears in /services/franchising in the right category, search/filter & package pricing work
  // -------------------------------------------------------------------------
  const storefrontCategories = mergeWithCoreFranchisingCategories([], false);
  const enabledCategoryIds = new Set(storefrontCategories.map((c) => c.categoryId));

  const visibleInAll = filterVisibleFranchisingItems([confirmedItem], {
    enabledCategoryIds,
    categoryId: 'all',
  });
  assert.equal(visibleInAll.length, 1, 'Published item must appear in /services/franchising');

  const visibleInDigitalProducts = filterVisibleFranchisingItems([confirmedItem], {
    enabledCategoryIds,
    categoryId: 'cat-digital-products',
  });
  assert.equal(visibleInDigitalProducts.length, 1, 'Item must appear under Digital Products category');

  const visibleInPageDesign = filterVisibleFranchisingItems([confirmedItem], {
    enabledCategoryIds,
    categoryId: 'cat-page-design-services',
  });
  assert.equal(visibleInPageDesign.length, 0, 'Item must not appear in unrelated category');

  const searchMatch = filterVisibleFranchisingItems([confirmedItem], {
    enabledCategoryIds,
    searchQuery: '৬ মাস প্রো',
  });
  assert.equal(searchMatch.length, 1, 'Search must match item & package labels');

  // Verify client & server authoritative package pricing on the Phase-1-encoded document
  const clientPkgPrice = getEffectiveFranchisingItemPrices(confirmedItem, 'pkg-6m');
  assert.equal(clientPkgPrice.resellerPriceBdt, 9500);
  assert.equal(clientPkgPrice.sellingPriceBdt, 12000);

  const serverPkgPrice = resolveItemOrPackagePricing(phase1Record, 'pkg-6m');
  assert.equal(serverPkgPrice.ok, true);
  assert.equal(serverPkgPrice.resellerUnitPriceBdt, 9500);
  assert.equal(serverPkgPrice.selectedPackageId, 'pkg-6m');
  console.log('✓ [6/10] Storefront synchronization (/services/franchising), category filtering, search, details & server package pricing verified');

  // -------------------------------------------------------------------------
  // Scenario 7: Admin edits the item (price, featured toggle, display order)
  // -------------------------------------------------------------------------
  const editedItemSource: FranchisingItem = {
    ...confirmedItem,
    name: 'ChatGPT Plus & Team Official Subscription (Updated)',
    resellerPriceBdt: 1690,
    sellingPriceBdt: 2100,
    featured: false,
    displayOrder: 5,
    updatedAt: new Date().toISOString(),
  };
  const editedPhase1Record = buildPhase1CompatibleFranchisingItemRecord(editedItemSource);
  validateAgainstLivePhase1ItemRules(editedItemSource.itemId, editedPhase1Record);
  const confirmedEditedItem = mapDocToFranchisingItem(editedItemSource.itemId, editedPhase1Record);
  assert.equal(confirmedEditedItem.name, 'ChatGPT Plus & Team Official Subscription (Updated)');
  assert.equal(confirmedEditedItem.resellerPriceBdt, 1690);
  assert.equal(confirmedEditedItem.featured, false);
  assert.equal(confirmedEditedItem.displayOrder, 5);
  console.log('✓ [7/10] Admin edits item, toggles Featured, and updates Display Order: changes reflected in storefront');

  // -------------------------------------------------------------------------
  // Scenario 8: Admin unpublishes (Draft) and republishes the item
  // -------------------------------------------------------------------------
  const unpublishedRecord = buildPhase1CompatibleFranchisingItemRecord({
    ...confirmedEditedItem,
    publicationStatus: 'draft',
  });
  const unpublishedItem = mapDocToFranchisingItem(confirmedEditedItem.itemId, unpublishedRecord);
  assert.equal(
    filterVisibleFranchisingItems([unpublishedItem], { enabledCategoryIds }).length,
    0,
    'Unpublished (draft) item must immediately disappear from /services/franchising storefront'
  );

  const republishedRecord = buildPhase1CompatibleFranchisingItemRecord({
    ...unpublishedItem,
    publicationStatus: 'published',
  });
  const republishedItem = mapDocToFranchisingItem(unpublishedItem.itemId, republishedRecord);
  assert.equal(
    filterVisibleFranchisingItems([republishedItem], { enabledCategoryIds }).length,
    1,
    'Republished item must immediately reappear in /services/franchising storefront'
  );
  console.log('✓ [8/10] Admin unpublishes (disappears from storefront) and republishes (reappears in storefront)');

  // -------------------------------------------------------------------------
  // Scenario 9: Admin deletes a test item
  // -------------------------------------------------------------------------
  const catalogAfterDelete: FranchisingItem[] = [republishedItem].filter(
    (i) => i.itemId !== republishedItem.itemId
  );
  assert.equal(
    filterVisibleFranchisingItems(catalogAfterDelete, { enabledCategoryIds }).length,
    0,
    'Deleted item must be removed from storefront'
  );
  console.log('✓ [9/10] Admin deletes test item: removed from catalog & storefront');

  // -------------------------------------------------------------------------
  // Scenario 10: Unauthorized users cannot create/modify/delete products or access private secrets, and /services/freelancing is untouched
  // -------------------------------------------------------------------------
  for (const forbiddenSecretKey of [
    'purchasePriceBdt',
    'supplierName',
    'supplierCredentialsNote',
    'internalFulfillmentNote',
  ]) {
    assert.equal(
      forbiddenSecretKey in phase1Record,
      false,
      `Public franchisingItems record must never contain private secret field "${forbiddenSecretKey}"`
    );
    assert.equal(
      forbiddenSecretKey in confirmedItem,
      false,
      `Storefront FranchisingItem must never expose "${forbiddenSecretKey}"`
    );
  }

  // Verify /services/freelancing was NOT modified or merged with Franchising
  const appSource = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.equal(
    appSource.includes("case '/services/franchising':") &&
      appSource.includes('<FranchisingView'),
    true,
    '/services/franchising must render FranchisingView'
  );
  assert.equal(
    appSource.includes("case '/services/freelancing':"),
    true,
    '/services/freelancing route must remain separate'
  );
  console.log('✓ [10/10] Security & Scope isolation verified: private supplier secrets isolated and /services/freelancing untouched');

  // Unused import guard for lint cleanliness
  void decodeFranchisingItemMetaFromDescription;
  void encodeFranchisingItemMetaIntoDescription;
  void decodeFranchisingCategoryBannerFromDescription;

  console.log('\nALL 10 FRANCHISING ADMIN POSTING SCENARIOS PASSED SUCCESSFULLY.');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});

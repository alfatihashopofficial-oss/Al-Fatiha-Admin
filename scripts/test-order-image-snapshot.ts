import assert from 'node:assert/strict';
import {
  extractValidProductImageUrl,
  formatSelectedVariant,
  isValidOrderImageUrl,
  resolveOrderItemProductImage,
} from '../src/utils/orderImageResolver';
import { OrderCartItem, OrderRecord, ProductItem } from '../src/types/commerce';

console.log('=== Starting Order Product Image Snapshot & Admin Resolution Verification ===\n');

// 1. Test URL validation & detection of legacy 1500-char truncated base64 URLs
const validStorageUrl =
  'https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/products%2Fprod-test-101%2Fmain.webp?alt=media&token=9a8b7c6d-1234-5678-9abc-def012345678';
assert.equal(
  isValidOrderImageUrl(validStorageUrl),
  true,
  'Firebase Storage download URL must be valid'
);

// Create a realistic >1500 character compressed WebP data URL (e.g., 12,500 chars)
const fullDataUrl =
  'data:image/webp;base64,' + 'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA='.repeat(220);
assert.ok(fullDataUrl.length > 10000, 'Full data URL is > 10,000 chars');
assert.equal(
  isValidOrderImageUrl(fullDataUrl),
  true,
  'Complete >1500 char data URL must be valid'
);

// Legacy truncated data URL (exactly 1500 chars from old .slice(0, 1500) bug)
const legacyTruncated1500 = fullDataUrl.slice(0, 1500);
assert.equal(legacyTruncated1500.length, 1500);
assert.equal(
  isValidOrderImageUrl(legacyTruncated1500),
  false,
  'Legacy 1500-char truncated data URL must be rejected so catalog fallback triggers'
);

// Reject temporary device blob/local paths
assert.equal(isValidOrderImageUrl('blob:https://example.com/1234-5678'), false);
assert.equal(isValidOrderImageUrl('file:///storage/emulated/0/DCIM/img.jpg'), false);
assert.equal(isValidOrderImageUrl(''), false);

console.log('✅ Test 1 Passed: Image URL validation & 1500-char truncation detection');

const testBaseProduct: ProductItem = {
  id: 'prod-test-base',
  sku: 'AF-BASE-101',
  name: 'Test Base Product',
  bengaliSubtitle: 'টেস্ট সাবটাইটেল',
  bengaliDescription: 'বিবরণ',
  englishDescription: 'Description',
  shortDescription: 'Short',
  mainImage: 'https://example.com/base.jpg',
  additionalImages: [],
  imageUrl: 'https://example.com/base.jpg',
  category: "Men's Fashion",
  subcategory: 'Panjabi',
  resellerBasePriceBdt: 850,
  suggestedCustomerPriceBdt: 1250,
  availableSizes: ['L', 'XL'],
  availableColors: ['Black'],
  stockStatus: 'in_stock',
  stockQuantity: 10,
  publicationStatus: 'published',
  deliveryEstimate: '1-3 days',
  specifications: ['Cotton'],
  priceBdt: 1250,
  suggestedResellerPriceBdt: 1250,
  isSampleDemo: false,
  isPlaceholderDemo: false,
  createdAt: '2026-10-29T01:00:00.000Z',
  updatedAt: '2026-10-29T01:00:00.000Z',
};

// 2. Test Single-Product Order Snapshot Preservation (Firebase Storage URL & >1500 char Data URL)
const uploadedProductA: ProductItem = {
  ...testBaseProduct,
  id: 'prod-uploaded-panjabi-01',
  sku: 'AF-PAN-901',
  name: 'প্রিমিয়াম এমব্রয়ডারি পাঞ্জাবি (Uploaded)',
  mainImage: fullDataUrl,
  imageUrl: fullDataUrl,
  resellerBasePriceBdt: 850,
  suggestedCustomerPriceBdt: 1250,
};

const uploadedProductB: ProductItem = {
  ...testBaseProduct,
  id: 'prod-uploaded-borkha-02',
  sku: 'AF-BOR-902',
  name: 'দুবাই চেরি বোরকা সেট (Storage URL)',
  mainImage: validStorageUrl,
  imageUrl: validStorageUrl,
  resellerBasePriceBdt: 1400,
  suggestedCustomerPriceBdt: 1950,
};

const orderItemA: OrderCartItem = {
  productId: uploadedProductA.id,
  productName: uploadedProductA.name,
  productSku: uploadedProductA.sku,
  productSKU: uploadedProductA.sku,
  mainImage: extractValidProductImageUrl(uploadedProductA),
  productImageUrl: extractValidProductImageUrl(uploadedProductA),
  selectedSize: 'XL',
  selectedColor: 'মেরুন (Maroon)',
  selectedVariant: formatSelectedVariant('XL', 'মেরুন (Maroon)'),
  quantity: 2,
  unitPrice: 1250,
  resellerPrice: 850,
  sellingPrice: 1250,
  basePricePerUnitBdt: 850,
  sellingPricePerUnitBdt: 1250,
  itemTotalBdt: 2500,
  itemGrossMarginBdt: 800,
  productCategorySnapshot: uploadedProductA.category,
};

const singleOrder: OrderRecord = {
  orderId: 'AF-TEST-SINGLE-01',
  ownerUid: 'reseller-uid-01',
  ownerEmail: 'reseller@alfatiha.shop',
  ownerName: 'টেস্ট রিসেলার',
  resellerName: 'টেস্ট রিসেলার',
  productId: orderItemA.productId,
  productName: orderItemA.productName,
  productNameSnapshot: orderItemA.productName,
  productSKU: orderItemA.productSKU,
  productSkuSnapshot: orderItemA.productSku,
  productCategorySnapshot: 'Islamic Fashion',
  productImageUrl: orderItemA.productImageUrl,
  mainImageSnapshot: orderItemA.mainImage,
  selectedSize: orderItemA.selectedSize,
  selectedColor: orderItemA.selectedColor,
  selectedVariant: orderItemA.selectedVariant,
  cartItems: [orderItemA],
  customerFullName: 'মোঃ আব্দুল করিম',
  customerMobile: '01712345678',
  deliveryAddress: 'রোড ৫, ধানমন্ডি',
  district: 'ঢাকা',
  area: 'ধানমন্ডি',
  customerThana: 'ধানমন্ডি',
  deliveryZone: 'inside_dhaka',
  quantity: 2,
  unitPrice: 1250,
  resellerPrice: 850,
  sellingPrice: 1250,
  basePricePerUnitBdt: 850,
  sellingPricePerUnitBdt: 1250,
  quantitySubtotalBdt: 2500,
  productBaseCostBdt: 1700,
  potentialGrossMarginBdt: 800,
  deliveryChargeBdt: 80,
  customerPayableTotalBdt: 2580,
  paymentMethod: 'cash_on_delivery',
  paymentStatus: 'unpaid_cod',
  status: 'pending',
  orderNotes: '',
  cancelReason: '',
  cancelRequestStatus: 'none',
  returnReason: '',
  returnRequestStatus: 'none',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

assert.equal(singleOrder.productImageUrl, fullDataUrl);
assert.equal(singleOrder.cartItems?.[0].productImageUrl, fullDataUrl);
assert.ok((singleOrder.productImageUrl?.length || 0) > 10000);

const resolvedSingle = resolveOrderItemProductImage({
  item: singleOrder.cartItems![0],
  order: singleOrder,
  catalogProducts: [uploadedProductA, uploadedProductB],
});
assert.equal(resolvedSingle.imageUrl, fullDataUrl);
assert.equal(resolvedSingle.source, 'order_snapshot');
console.log('✅ Test 2 Passed: Single-product order saves & resolves exact full image URL (>10KB)');

// 3. Test Editing or Deleting Original Product Does Not Change Historical Order Snapshot
const editedProductA: ProductItem = {
  ...uploadedProductA,
  name: 'নতুন নাম (Edited Product)',
  mainImage: 'https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/products%2Fcompletely-new-image.webp?alt=media',
  imageUrl: 'https://firebasestorage.googleapis.com/v0/b/imagined-garden-1ggh3.firebasestorage.app/o/products%2Fcompletely-new-image.webp?alt=media',
};

const resolvedAfterEdit = resolveOrderItemProductImage({
  item: singleOrder.cartItems![0],
  order: singleOrder,
  catalogProducts: [editedProductA], // Catalog has new image
  demoProducts: [],
});
assert.equal(
  resolvedAfterEdit.imageUrl,
  fullDataUrl,
  'Historical order must still display its order-time productImageUrl after catalog product edit'
);
assert.equal(resolvedAfterEdit.source, 'order_snapshot');

const resolvedAfterDelete = resolveOrderItemProductImage({
  item: singleOrder.cartItems![0],
  order: singleOrder,
  catalogProducts: [], // Product completely deleted from catalog
  demoProducts: [],
});
assert.equal(
  resolvedAfterDelete.imageUrl,
  fullDataUrl,
  'Historical order must still display its order-time productImageUrl after catalog product deletion'
);
console.log('✅ Test 3 Passed: Editing or deleting original product preserves historical order snapshot image');

// 4. Test Multi-Product Order Distinct Image Resolution (No Cross-Contamination)
const orderItemB: OrderCartItem = {
  productId: uploadedProductB.id,
  productName: uploadedProductB.name,
  productSku: uploadedProductB.sku,
  productSKU: uploadedProductB.sku,
  mainImage: validStorageUrl,
  productImageUrl: validStorageUrl,
  selectedSize: '54',
  selectedColor: 'কালো (Black)',
  selectedVariant: formatSelectedVariant('54', 'কালো (Black)'),
  quantity: 1,
  unitPrice: 1950,
  resellerPrice: 1400,
  sellingPrice: 1950,
  basePricePerUnitBdt: 1400,
  sellingPricePerUnitBdt: 1950,
  itemTotalBdt: 1950,
  itemGrossMarginBdt: 550,
  productCategorySnapshot: uploadedProductB.category,
};

const multiOrder: OrderRecord = {
  ...singleOrder,
  orderId: 'AF-TEST-MULTI-02',
  cartItems: [orderItemA, orderItemB],
  quantity: 3,
};

const resolvedMultiItem0 = resolveOrderItemProductImage({
  item: multiOrder.cartItems![0],
  order: multiOrder,
  catalogProducts: [uploadedProductA, uploadedProductB],
});
const resolvedMultiItem1 = resolveOrderItemProductImage({
  item: multiOrder.cartItems![1],
  order: multiOrder,
  catalogProducts: [uploadedProductA, uploadedProductB],
});

assert.equal(resolvedMultiItem0.imageUrl, fullDataUrl);
assert.equal(resolvedMultiItem1.imageUrl, validStorageUrl);
assert.notEqual(resolvedMultiItem0.imageUrl, resolvedMultiItem1.imageUrl);
console.log('✅ Test 4 Passed: Multi-product order displays each item with its own exact image');

// 5. Test Legacy Order Recovery (Missing or 1500-char Truncated Image -> Looks up by productId)
const legacyOrderItemWithTruncatedImg: OrderCartItem = {
  ...orderItemA,
  productImageUrl: undefined,
  mainImage: legacyTruncated1500, // Corrupted 1500-char string from old bug
};

const legacyOrder: OrderRecord = {
  ...singleOrder,
  orderId: 'AF-LEGACY-03',
  productImageUrl: undefined,
  mainImageSnapshot: legacyTruncated1500,
  cartItems: [legacyOrderItemWithTruncatedImg],
};

const resolvedLegacyExistingProduct = resolveOrderItemProductImage({
  item: legacyOrder.cartItems![0],
  order: legacyOrder,
  catalogProducts: [uploadedProductA, uploadedProductB],
});
assert.equal(
  resolvedLegacyExistingProduct.imageUrl,
  fullDataUrl,
  'Legacy order with truncated 1500-char image must recover exact product image from catalog by productId'
);
assert.equal(resolvedLegacyExistingProduct.source, 'catalog_lookup');
console.log('✅ Test 5 Passed: Existing legacy orders with missing/truncated image recover image via productId lookup');

// 6. Test Legacy Order where Original Product was Deleted -> Clean Unavailable Fallback (Never Unrelated Image)
const deletedLegacyOrder: OrderRecord = {
  ...legacyOrder,
  orderId: 'AF-LEGACY-DELETED-04',
  productId: 'prod-deleted-9999',
  cartItems: [
    {
      ...legacyOrderItemWithTruncatedImg,
      productId: 'prod-deleted-9999',
    },
  ],
};

const resolvedDeletedLegacy = resolveOrderItemProductImage({
  item: deletedLegacyOrder.cartItems![0],
  order: deletedLegacyOrder,
  catalogProducts: [uploadedProductA, uploadedProductB],
});
assert.equal(
  resolvedDeletedLegacy.imageUrl,
  '',
  'Deleted legacy order without snapshot must not assign an unrelated product image'
);
assert.equal(resolvedDeletedLegacy.source, 'unavailable');
console.log('✅ Test 6 Passed: Legacy order for deleted product shows clean unavailable state without unrelated image');

console.log('\n🎉 ALL ORDER PRODUCT IMAGE SNAPSHOT & ADMIN RENDERING TESTS PASSED!');

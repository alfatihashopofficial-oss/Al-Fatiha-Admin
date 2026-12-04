import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { OrderCartItem, ProductItem } from '../types/commerce';
import { db } from './firebaseClient';
import {
  getProductColorVariants,
  resolveParentProductId,
  resolveProductColorVariantImage,
} from '../utils/orderImageResolver';

const CART_STORAGE_KEY = 'alfatiha_reseller_order_cart';
const CART_EVENT_NAME = 'alfatiha-cart-updated';
const USER_CARTS_COLLECTION = 'userCarts';

let inMemoryCartCache: OrderCartItem[] = [];
let hasInitializedCartFromStorage = false;
let lastExplicitClearTimestamp = 0;
let activeCartUid: string | null = null;
let firestoreCartUnsubscribe: Unsubscribe | null = null;
let isApplyingRemoteCartSnapshot = false;
let latestCatalogProductsCache: ProductItem[] = [];

function normalizeCartItemShape(raw: OrderCartItem): OrderCartItem {
  const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
  const basePrice = Math.max(1, Math.round(Number(raw.basePricePerUnitBdt ?? raw.resellerPrice) || 1));
  const sellPrice = Math.max(
    basePrice,
    Math.round(Number(raw.sellingPricePerUnitBdt ?? raw.sellingPrice ?? raw.unitPrice) || basePrice)
  );
  const cleanImageUrl = String(
    raw.colorImage || raw.productImageUrl || raw.mainImage || ''
  ).trim();
  const cleanSku = String(raw.productSKU || raw.productSku || 'AF-SKU').trim();
  const cleanColor = String(raw.selectedColor || 'Default').trim();
  const cleanSize = String(raw.selectedSize || 'Standard').trim();
  const cleanVariant =
    raw.selectedVariant || `Size: ${cleanSize} | Color: ${cleanColor}`;
  const cleanVariantId =
    raw.variantId || `${raw.productId}__${cleanSize}__${cleanColor}`;
  const cleanParentId = raw.parentProductId || raw.productId;
  const cleanVariantProductId = raw.variantProductId || raw.productId;
  const lineTotal = qty * sellPrice;

  return {
    productId: String(raw.productId).trim(),
    parentProductId: String(cleanParentId).trim(),
    variantProductId: String(cleanVariantProductId).trim(),
    variantId: String(cleanVariantId).trim(),
    productName: String(raw.productName || 'Product').trim(),
    productSku: cleanSku,
    productSKU: cleanSku,
    mainImage: cleanImageUrl,
    productImageUrl: cleanImageUrl,
    colorImage: cleanImageUrl,
    selectedColor: cleanColor,
    selectedSize: cleanSize,
    selectedVariant: cleanVariant,
    quantity: qty,
    unitPrice: sellPrice,
    unitAdminPriceBdt: basePrice,
    resellerPrice: basePrice,
    sellingPrice: sellPrice,
    basePricePerUnitBdt: basePrice,
    sellingPricePerUnitBdt: sellPrice,
    itemTotalBdt: lineTotal,
    lineTotalBdt: lineTotal,
    itemGrossMarginBdt: qty * (sellPrice - basePrice),
    productCategorySnapshot: raw.productCategorySnapshot || 'General',
    isOutOfStock: Boolean(raw.isOutOfStock),
    ...(typeof raw.availableStockQuantity === 'number'
      ? { availableStockQuantity: raw.availableStockQuantity }
      : {}),
    ...(raw.sourceProject ? { sourceProject: raw.sourceProject } : {}),
  };
}

function deduplicateCartItems(items: OrderCartItem[]): OrderCartItem[] {
  const map = new Map<string, OrderCartItem>();
  for (const raw of items) {
    if (!raw || typeof raw.productId !== 'string' || !raw.productId.trim() || raw.quantity <= 0) {
      continue;
    }
    const item = normalizeCartItemShape(raw);
    const key = `${item.productId}::${item.selectedSize.toLowerCase()}::${item.selectedColor.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      const mergedQty = existing.quantity + item.quantity;
      const effectiveSell = Math.max(existing.sellingPricePerUnitBdt, item.sellingPricePerUnitBdt);
      const effectiveBase = item.basePricePerUnitBdt || existing.basePricePerUnitBdt;
      const lineTotal = mergedQty * effectiveSell;
      map.set(key, {
        ...existing,
        ...item,
        quantity: mergedQty,
        basePricePerUnitBdt: effectiveBase,
        resellerPrice: effectiveBase,
        unitAdminPriceBdt: effectiveBase,
        sellingPricePerUnitBdt: effectiveSell,
        sellingPrice: effectiveSell,
        unitPrice: effectiveSell,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt: mergedQty * (effectiveSell - effectiveBase),
      });
    } else {
      map.set(key, item);
    }
  }
  return Array.from(map.values());
}

function applyLiveCatalogToItems(
  items: OrderCartItem[],
  catalogProducts: ProductItem[]
): OrderCartItem[] {
  if (!catalogProducts || catalogProducts.length === 0) {
    return items;
  }
  const hasRealFirestoreProducts = catalogProducts.some((p) => !p.isSampleDemo);
  const productMap = new Map<string, ProductItem>();
  for (const p of catalogProducts) {
    productMap.set(p.id, p);
  }

  return items.map((item) => {
    const liveProduct =
      productMap.get(item.productId) ||
      (item.variantProductId ? productMap.get(item.variantProductId) : undefined) ||
      (item.parentProductId ? productMap.get(item.parentProductId) : undefined);

    if (!liveProduct) {
      return item;
    }

    // If real products exist in Firestore and this item was from sample demo data, mark unavailable
    const isDemoRetired = Boolean(hasRealFirestoreProducts && liveProduct.isSampleDemo);
    const isProductOutOfStock =
      isDemoRetired ||
      liveProduct.stockStatus === 'out_of_stock' ||
      (typeof liveProduct.stockQuantity === 'number' && liveProduct.stockQuantity <= 0);

    const trustedBasePrice = Math.max(1, Math.round(Number(liveProduct.resellerBasePriceBdt) || item.basePricePerUnitBdt));
    const trustedSellPrice = Math.max(trustedBasePrice, Math.round(Number(item.sellingPricePerUnitBdt) || trustedBasePrice));
    const qty = Math.max(1, item.quantity);
    const lineTotal = qty * trustedSellPrice;

    const exactVariantImg =
      resolveProductColorVariantImage(liveProduct, item.selectedColor, catalogProducts) ||
      item.colorImage ||
      item.productImageUrl ||
      item.mainImage ||
      liveProduct.mainImage ||
      liveProduct.imageUrl ||
      '';

    return {
      ...item,
      productName: liveProduct.name || item.productName,
      productSku: liveProduct.sku || item.productSku,
      productSKU: liveProduct.sku || item.productSKU || item.productSku,
      mainImage: exactVariantImg,
      productImageUrl: exactVariantImg,
      colorImage: exactVariantImg,
      basePricePerUnitBdt: trustedBasePrice,
      unitAdminPriceBdt: trustedBasePrice,
      resellerPrice: trustedBasePrice,
      sellingPricePerUnitBdt: trustedSellPrice,
      sellingPrice: trustedSellPrice,
      unitPrice: trustedSellPrice,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt: qty * (trustedSellPrice - trustedBasePrice),
      isOutOfStock: isProductOutOfStock,
      availableStockQuantity:
        typeof liveProduct.stockQuantity === 'number' ? liveProduct.stockQuantity : undefined,
    };
  });
}

async function persistCartToFirestore(uid: string, items: OrderCartItem[]): Promise<void> {
  if (!uid) return;
  try {
    const cleanItems = items.slice(0, 60).map((item) => {
      const normalized = normalizeCartItemShape(item);
      // Avoid exceeding Firestore 1MB document limit if items have base64 data URIs
      const rawImg = normalized.mainImage;
      const isDataUri = rawImg.toLowerCase().startsWith('data:image/');
      const safeImg = isDataUri
        ? rawImg.length <= 18000
          ? rawImg
          : ''
        : rawImg.slice(0, 2048);
      return {
        ...normalized,
        mainImage: safeImg,
        productImageUrl: isDataUri ? '' : safeImg,
        colorImage: isDataUri ? '' : safeImg,
      };
    });

    await setDoc(
      doc(db, USER_CARTS_COLLECTION, uid),
      {
        uid,
        items: cleanItems,
        itemCount: cleanItems.length,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Keep local storage intact if offline or network interrupted
  }
}

/**
 * Retrieves the current cart items safely.
 * Uses in-memory cache as the authoritative runtime store once initialized so
 * localStorage QuotaExceededError (e.g., from large base64 product images) never loses items.
 */
export function getCartItems(): OrderCartItem[] {
  if (hasInitializedCartFromStorage) {
    return [...inMemoryCartCache];
  }
  try {
    if (typeof localStorage === 'undefined') {
      hasInitializedCartFromStorage = true;
      return [...inMemoryCartCache];
    }
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    hasInitializedCartFromStorage = true;
    if (!raw) return [...inMemoryCartCache];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const valid = parsed
        .filter((item) => item && typeof item.productId === 'string' && Number(item.quantity) > 0)
        .map((item) => normalizeCartItemShape(item));
      const hydrated =
        latestCatalogProductsCache.length > 0
          ? applyLiveCatalogToItems(valid, latestCatalogProductsCache)
          : valid;
      inMemoryCartCache = hydrated;
      return [...inMemoryCartCache];
    }
    return [...inMemoryCartCache];
  } catch {
    hasInitializedCartFromStorage = true;
    return [...inMemoryCartCache];
  }
}

/**
 * Saves cart items to in-memory cache, localStorage (with compact fallback for large base64 images),
 * dispatches a cross-component event, and persists to Firestore for authenticated users.
 */
function saveCartItems(items: OrderCartItem[], skipFirestoreSync = false): OrderCartItem[] {
  const reconciled =
    latestCatalogProductsCache.length > 0
      ? applyLiveCatalogToItems(items, latestCatalogProductsCache)
      : items.map((item) => normalizeCartItemShape(item));
  inMemoryCartCache = [...reconciled];
  hasInitializedCartFromStorage = true;

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(reconciled));
    } catch {
      // Fallback: if base64 images exceed localStorage 5MB quota, store compact items without huge inline data URIs
      try {
        const compactForStorage = reconciled.map((item) => {
          const compactImg =
            item.mainImage && item.mainImage.length > 2048 ? '' : item.mainImage;
          return {
            ...item,
            mainImage: compactImg,
            productImageUrl: compactImg,
            colorImage: compactImg,
          };
        });
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(compactForStorage));
      } catch {
        // Ignore storage quota / restricted storage issues; inMemoryCartCache remains intact
      }
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent(CART_EVENT_NAME, { detail: [...reconciled] })
      );
    } catch {
      // Ignore event dispatch errors
    }
  }

  if (!skipFirestoreSync && !isApplyingRemoteCartSnapshot && activeCartUid) {
    void persistCartToFirestore(activeCartUid, reconciled);
  }

  return [...reconciled];
}

/**
 * Binds the persistent cart to the currently authenticated user's UID in Firestore (`/userCarts/{uid}`).
 * Merges any uncommitted local guest cart items with the user's saved Firestore cart on login
 * without duplicating variants or losing items, and keeps the cart synchronized in real time.
 */
export function bindCartAuthenticatedUser(uid: string | null): () => void {
  const normalizedUid = uid ? uid.trim() : null;
  if (activeCartUid === normalizedUid && firestoreCartUnsubscribe) {
    return () => {};
  }

  if (firestoreCartUnsubscribe) {
    firestoreCartUnsubscribe();
    firestoreCartUnsubscribe = null;
  }

  activeCartUid = normalizedUid;
  if (!normalizedUid) {
    return () => {};
  }

  let initialMergeDone = false;
  const cartDocRef = doc(db, USER_CARTS_COLLECTION, normalizedUid);

  // Perform initial merge between local guest cart and remote Firestore cart
  getDoc(cartDocRef)
    .then((snap) => {
      if (activeCartUid !== normalizedUid) return;
      const localItems = getCartItems();
      let remoteItems: OrderCartItem[] = [];

      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data?.items)) {
          remoteItems = data.items.filter(
            (item: unknown): item is OrderCartItem =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as OrderCartItem).productId === 'string' &&
                  Number((item as OrderCartItem).quantity) > 0
              )
          );
        }
      }

      // Merge remote + local without duplicating identical (productId + size + color)
      const mergedMap = new Map<string, OrderCartItem>();
      for (const rItem of remoteItems) {
        const norm = normalizeCartItemShape(rItem);
        const key = `${norm.productId}::${norm.selectedSize.toLowerCase()}::${norm.selectedColor.toLowerCase()}`;
        mergedMap.set(key, norm);
      }
      for (const lItem of localItems) {
        const norm = normalizeCartItemShape(lItem);
        const key = `${norm.productId}::${norm.selectedSize.toLowerCase()}::${norm.selectedColor.toLowerCase()}`;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, norm);
        } else {
          // Prefer local quantity/sellingPrice if updated during current session while preserving remote images if local lacks them
          const existingRemote = mergedMap.get(key)!;
          const resolvedImg =
            norm.colorImage ||
            norm.productImageUrl ||
            norm.mainImage ||
            existingRemote.colorImage ||
            existingRemote.productImageUrl ||
            existingRemote.mainImage ||
            '';
          const effectiveQty = Math.max(existingRemote.quantity, norm.quantity);
          const effectiveSell = Math.max(
            existingRemote.basePricePerUnitBdt,
            norm.sellingPricePerUnitBdt || existingRemote.sellingPricePerUnitBdt
          );
          const lineTotal = effectiveQty * effectiveSell;
          mergedMap.set(key, {
            ...existingRemote,
            ...norm,
            mainImage: resolvedImg,
            productImageUrl: resolvedImg,
            colorImage: resolvedImg,
            quantity: effectiveQty,
            sellingPricePerUnitBdt: effectiveSell,
            sellingPrice: effectiveSell,
            unitPrice: effectiveSell,
            itemTotalBdt: lineTotal,
            lineTotalBdt: lineTotal,
            itemGrossMarginBdt: effectiveQty * (effectiveSell - norm.basePricePerUnitBdt),
          });
        }
      }

      const mergedList = Array.from(mergedMap.values());
      initialMergeDone = true;
      saveCartItems(mergedList, false);
    })
    .catch(() => {
      initialMergeDone = true;
    });

  firestoreCartUnsubscribe = onSnapshot(
    cartDocRef,
    (snap) => {
      if (!initialMergeDone || activeCartUid !== normalizedUid) return;
      if (snap.metadata?.hasPendingWrites) return;
      if (!snap.exists()) return;
      const data = snap.data();
      if (!Array.isArray(data?.items)) return;

      const remoteItems = data.items.filter(
        (item: unknown): item is OrderCartItem =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as OrderCartItem).productId === 'string' &&
              Number((item as OrderCartItem).quantity) > 0
          )
      );

      const localItems = getCartItems();
      // Prevent a stale empty remote snapshot from wiping out active local cart items unless clearCart() was recently called
      if (
        remoteItems.length === 0 &&
        localItems.length > 0 &&
        Date.now() - lastExplicitClearTimestamp > 5000
      ) {
        return;
      }

      const restoredWithLocalImages = remoteItems.map((rItem) => {
        const norm = normalizeCartItemShape(rItem);
        if (!norm.mainImage) {
          const matchLocal = localItems.find(
            (l) =>
              l.productId === norm.productId &&
              l.selectedSize === norm.selectedSize &&
              l.selectedColor === norm.selectedColor
          );
          if (matchLocal) {
            const fallbackImg =
              matchLocal.colorImage || matchLocal.productImageUrl || matchLocal.mainImage || '';
            return {
              ...norm,
              mainImage: fallbackImg,
              productImageUrl: fallbackImg,
              colorImage: fallbackImg,
            };
          }
        }
        return norm;
      });

      const currentSerialized = JSON.stringify(
        localItems.map((i) => ({
          id: i.productId,
          sz: i.selectedSize,
          cl: i.selectedColor,
          q: i.quantity,
          sp: i.sellingPricePerUnitBdt,
          bp: i.basePricePerUnitBdt,
          oos: Boolean(i.isOutOfStock),
        }))
      );
      const nextReconciled =
        latestCatalogProductsCache.length > 0
          ? applyLiveCatalogToItems(restoredWithLocalImages, latestCatalogProductsCache)
          : restoredWithLocalImages;
      const nextSerialized = JSON.stringify(
        nextReconciled.map((i) => ({
          id: i.productId,
          sz: i.selectedSize,
          cl: i.selectedColor,
          q: i.quantity,
          sp: i.sellingPricePerUnitBdt,
          bp: i.basePricePerUnitBdt,
          oos: Boolean(i.isOutOfStock),
        }))
      );

      if (currentSerialized !== nextSerialized) {
        isApplyingRemoteCartSnapshot = true;
        saveCartItems(nextReconciled, true);
        isApplyingRemoteCartSnapshot = false;
      }
    },
    () => {
      // Ignore permission/offline listener error and rely on localStorage fallback
    }
  );

  return () => {
    if (firestoreCartUnsubscribe) {
      firestoreCartUnsubscribe();
      firestoreCartUnsubscribe = null;
    }
  };
}

/**
 * Reconciles all current cart items against the live published product catalog:
 * - Updates base prices and recalculates totals using trusted current product prices.
 * - Flags any cart item whose product was marked Out of Stock by Admin (`isOutOfStock: true`)
 *   while preserving the cart entry so the reseller is informed and prevented from checking out
 *   unavailable items until restocked or removed.
 */
export function reconcileCartWithLiveProducts(products: ProductItem[]): OrderCartItem[] {
  latestCatalogProductsCache = Array.isArray(products) ? products : [];
  const current = getCartItems();
  if (current.length === 0 || latestCatalogProductsCache.length === 0) {
    return current;
  }

  const reconciled = applyLiveCatalogToItems(current, latestCatalogProductsCache);
  const changed = JSON.stringify(current) !== JSON.stringify(reconciled);
  if (changed) {
    return saveCartItems(reconciled, false);
  }
  return reconciled;
}

/**
 * Adds a product variant to the cart.
 * Prevents duplicate cart entries where the same product and same variant (productId + size + color)
 * are added unintentionally: updates selling price and merges quantity cleanly.
 * If size or color is different, appends as a separate cart item.
 */
export function addToCart(newItem: OrderCartItem): OrderCartItem[] {
  const current = getCartItems();

  // Match by productId + selectedSize + selectedColor to prevent duplicate variant rows
  const existingIdx = current.findIndex(
    (item) =>
      item.productId === newItem.productId &&
      item.selectedSize.trim().toLowerCase() === newItem.selectedSize.trim().toLowerCase() &&
      item.selectedColor.trim().toLowerCase() === newItem.selectedColor.trim().toLowerCase()
  );

  const cleanImageUrl = (
    newItem.colorImage ||
    newItem.productImageUrl ||
    newItem.mainImage ||
    ''
  ).trim();
  const cleanSku = (newItem.productSKU || newItem.productSku || 'AF-SKU').trim();
  const cleanVariant =
    newItem.selectedVariant ||
    `Size: ${newItem.selectedSize || 'Standard'} | Color: ${newItem.selectedColor || 'Default'}`;
  const cleanVariantId =
    newItem.variantId ||
    `${newItem.productId}__${newItem.selectedSize || 'Standard'}__${newItem.selectedColor || 'Default'}`;
  const cleanParentId = newItem.parentProductId || newItem.productId;
  const cleanVariantProductId = newItem.variantProductId || newItem.productId;

  let updated: OrderCartItem[];
  if (existingIdx >= 0) {
    updated = [...current];
    const prev = updated[existingIdx];
    const newQty = prev.quantity + newItem.quantity;
    const effectiveSellingPrice =
      newItem.sellingPricePerUnitBdt >= newItem.basePricePerUnitBdt
        ? newItem.sellingPricePerUnitBdt
        : prev.sellingPricePerUnitBdt;
    const resolvedImage =
      cleanImageUrl || prev.colorImage || prev.productImageUrl || prev.mainImage || '';
    const lineTotal = newQty * effectiveSellingPrice;
    updated[existingIdx] = {
      ...prev,
      parentProductId: cleanParentId,
      variantProductId: cleanVariantProductId,
      variantId: cleanVariantId,
      productSku: cleanSku,
      productSKU: cleanSku,
      mainImage: resolvedImage,
      productImageUrl: resolvedImage,
      colorImage: resolvedImage,
      selectedVariant: cleanVariant,
      quantity: newQty,
      unitPrice: effectiveSellingPrice,
      unitAdminPriceBdt: prev.basePricePerUnitBdt,
      resellerPrice: prev.basePricePerUnitBdt,
      sellingPrice: effectiveSellingPrice,
      sellingPricePerUnitBdt: effectiveSellingPrice,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt: newQty * (effectiveSellingPrice - prev.basePricePerUnitBdt),
    };
  } else {
    const effectiveSellingPrice = Math.max(
      newItem.basePricePerUnitBdt,
      newItem.sellingPricePerUnitBdt
    );
    const lineTotal = newItem.quantity * effectiveSellingPrice;
    const itemWithMargin: OrderCartItem = {
      ...newItem,
      parentProductId: cleanParentId,
      variantProductId: cleanVariantProductId,
      variantId: cleanVariantId,
      productSku: cleanSku,
      productSKU: cleanSku,
      mainImage: cleanImageUrl,
      productImageUrl: cleanImageUrl,
      colorImage: cleanImageUrl,
      selectedVariant: cleanVariant,
      unitPrice: effectiveSellingPrice,
      unitAdminPriceBdt: newItem.basePricePerUnitBdt,
      resellerPrice: newItem.basePricePerUnitBdt,
      sellingPrice: effectiveSellingPrice,
      sellingPricePerUnitBdt: effectiveSellingPrice,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt:
        newItem.quantity * (effectiveSellingPrice - newItem.basePricePerUnitBdt),
    };
    updated = [...current, itemWithMargin];
  }

  return saveCartItems(updated);
}

/**
 * Ensures a product variant exists in the cart with the exact specified quantity and selling price
 * without double-incrementing if it was already added during the current popup session.
 * All other previously selected products/variants in the cart remain untouched.
 */
export function upsertCartItem(targetItem: OrderCartItem): OrderCartItem[] {
  const current = getCartItems();
  const existingIdx = current.findIndex(
    (item) =>
      item.productId === targetItem.productId &&
      item.selectedSize.trim().toLowerCase() === targetItem.selectedSize.trim().toLowerCase() &&
      item.selectedColor.trim().toLowerCase() === targetItem.selectedColor.trim().toLowerCase()
  );

  const effectiveSellingPrice = Math.max(
    targetItem.basePricePerUnitBdt,
    targetItem.sellingPricePerUnitBdt
  );
  const effectiveQty = Math.max(1, targetItem.quantity);
  const cleanImageUrl = (
    targetItem.colorImage ||
    targetItem.productImageUrl ||
    targetItem.mainImage ||
    ''
  ).trim();
  const cleanSku = (targetItem.productSKU || targetItem.productSku || 'AF-SKU').trim();
  const cleanVariant =
    targetItem.selectedVariant ||
    `Size: ${targetItem.selectedSize || 'Standard'} | Color: ${targetItem.selectedColor || 'Default'}`;
  const cleanVariantId =
    targetItem.variantId ||
    `${targetItem.productId}__${targetItem.selectedSize || 'Standard'}__${targetItem.selectedColor || 'Default'}`;
  const cleanParentId = targetItem.parentProductId || targetItem.productId;
  const cleanVariantProductId = targetItem.variantProductId || targetItem.productId;
  const lineTotal = effectiveQty * effectiveSellingPrice;

  let updated: OrderCartItem[];
  if (existingIdx >= 0) {
    updated = [...current];
    const prev = updated[existingIdx];
    const resolvedImage =
      cleanImageUrl || prev.colorImage || prev.productImageUrl || prev.mainImage || '';
    updated[existingIdx] = {
      ...prev,
      ...targetItem,
      parentProductId: cleanParentId,
      variantProductId: cleanVariantProductId,
      variantId: cleanVariantId,
      productSku: cleanSku,
      productSKU: cleanSku,
      mainImage: resolvedImage,
      productImageUrl: resolvedImage,
      colorImage: resolvedImage,
      selectedVariant: cleanVariant,
      quantity: effectiveQty,
      unitPrice: effectiveSellingPrice,
      unitAdminPriceBdt: targetItem.basePricePerUnitBdt,
      resellerPrice: targetItem.basePricePerUnitBdt,
      sellingPrice: effectiveSellingPrice,
      sellingPricePerUnitBdt: effectiveSellingPrice,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt:
        effectiveQty * (effectiveSellingPrice - targetItem.basePricePerUnitBdt),
    };
  } else {
    updated = [
      ...current,
      {
        ...targetItem,
        parentProductId: cleanParentId,
        variantProductId: cleanVariantProductId,
        variantId: cleanVariantId,
        productSku: cleanSku,
        productSKU: cleanSku,
        mainImage: cleanImageUrl,
        productImageUrl: cleanImageUrl,
        colorImage: cleanImageUrl,
        selectedVariant: cleanVariant,
        quantity: effectiveQty,
        unitPrice: effectiveSellingPrice,
        unitAdminPriceBdt: targetItem.basePricePerUnitBdt,
        resellerPrice: targetItem.basePricePerUnitBdt,
        sellingPrice: effectiveSellingPrice,
        sellingPricePerUnitBdt: effectiveSellingPrice,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt:
          effectiveQty * (effectiveSellingPrice - targetItem.basePricePerUnitBdt),
      },
    ];
  }

  return saveCartItems(updated);
}

/**
 * Synchronizes multiple color selections (and their independent quantities) of a product
 * for a given size into the cart:
 * - Upserts every color with quantity > 0 using its exact mapped variant image URL, parentProductId, and variantProductId.
 * - Removes any color of this product + size whose quantity is 0.
 * - Preserves all other products and sizes already in the cart without creating duplicates.
 */
export function syncProductColorQuantitiesToCart(params: {
  product: ProductItem;
  selectedSize: string;
  sellingPricePerUnitBdt: number;
  colorQuantities: Record<string, number>;
  catalogProducts?: ProductItem[];
}): OrderCartItem[] {
  const { product, selectedSize, sellingPricePerUnitBdt, colorQuantities, catalogProducts } =
    params;
  const cleanSize = (selectedSize || product.availableSizes?.[0] || 'Standard').trim();
  const basePrice = product.resellerBasePriceBdt;
  const effectiveSellingPrice = Math.max(basePrice, Math.round(sellingPricePerUnitBdt || basePrice));
  const cleanSku = (product.sku || 'AF-SKU').trim();
  const parentProductId = resolveParentProductId(product);

  const colorVariants = getProductColorVariants(product, catalogProducts);
  const groupProductIds = new Set<string>([
    product.id,
    parentProductId,
    ...colorVariants.map((v) => v.variantProductId),
  ]);
  const current = getCartItems();

  // Keep items from other unrelated products or other sizes of this product group
  const nextCart: OrderCartItem[] = [];
  const handledColors = new Set<string>();
  let addedForThisProductCount = 0;

  for (const existing of current) {
    const belongsToSameGroup =
      existing.productId === product.id ||
      (existing.parentProductId && existing.parentProductId === parentProductId) ||
      groupProductIds.has(existing.productId);

    if (!belongsToSameGroup) {
      nextCart.push(existing);
      continue;
    }

    // If same product group but different size, keep it and sync unit selling price
    if (existing.selectedSize.trim().toLowerCase() !== cleanSize.toLowerCase()) {
      const qty = Math.max(1, existing.quantity);
      const exactColorImg =
        resolveProductColorVariantImage(product, existing.selectedColor, catalogProducts) ||
        existing.colorImage ||
        existing.productImageUrl ||
        existing.mainImage;
      const lineTotal = qty * effectiveSellingPrice;
      nextCart.push({
        ...existing,
        parentProductId: existing.parentProductId || parentProductId,
        variantProductId: existing.variantProductId || existing.productId,
        mainImage: exactColorImg,
        productImageUrl: exactColorImg,
        colorImage: exactColorImg,
        unitPrice: effectiveSellingPrice,
        unitAdminPriceBdt: existing.basePricePerUnitBdt,
        sellingPrice: effectiveSellingPrice,
        sellingPricePerUnitBdt: effectiveSellingPrice,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt: qty * (effectiveSellingPrice - existing.basePricePerUnitBdt),
      });
      continue;
    }

    // Same product group and same size: check desired quantity for this color
    const colorKey = existing.selectedColor;
    const matchedKey = Object.keys(colorQuantities).find(
      (k) => k.trim().toLowerCase() === colorKey.trim().toLowerCase()
    );
    const desiredQty = Math.max(
      0,
      Math.floor(Number((matchedKey ? colorQuantities[matchedKey] : colorQuantities[colorKey]) ?? 0))
    );
    handledColors.add(colorKey.toLowerCase());

    if (desiredQty > 0) {
      addedForThisProductCount++;
      const variantInfo = colorVariants.find(
        (v) => v.color.trim().toLowerCase() === colorKey.trim().toLowerCase()
      );
      const exactImg =
        variantInfo?.imageUrl ||
        resolveProductColorVariantImage(product, colorKey, catalogProducts) ||
        existing.colorImage ||
        existing.productImageUrl ||
        existing.mainImage;
      const cleanVariant = `Size: ${cleanSize} | Color: ${colorKey}`;
      const resolvedVariantProductId =
        variantInfo?.variantProductId || existing.variantProductId || product.id;
      const resolvedSku = variantInfo?.productSku || cleanSku;
      const lineTotal = desiredQty * effectiveSellingPrice;

      nextCart.push({
        ...existing,
        productId: resolvedVariantProductId,
        parentProductId: variantInfo?.parentProductId || parentProductId,
        variantProductId: resolvedVariantProductId,
        variantId: variantInfo?.variantId || `${resolvedVariantProductId}__${cleanSize}__${colorKey}`,
        productName: product.name,
        productSku: resolvedSku,
        productSKU: resolvedSku,
        mainImage: exactImg,
        productImageUrl: exactImg,
        colorImage: exactImg,
        selectedColor: colorKey,
        selectedSize: cleanSize,
        selectedVariant: cleanVariant,
        quantity: desiredQty,
        basePricePerUnitBdt: basePrice,
        sellingPricePerUnitBdt: effectiveSellingPrice,
        unitPrice: effectiveSellingPrice,
        unitAdminPriceBdt: basePrice,
        resellerPrice: basePrice,
        sellingPrice: effectiveSellingPrice,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt: desiredQty * (effectiveSellingPrice - basePrice),
        productCategorySnapshot: product.category,
      });
    }
    // If desiredQty === 0, we intentionally omit it so it is removed from the order!
  }

  // Append any newly selected colors (with quantity > 0) that weren't in current cart yet
  for (const variant of colorVariants) {
    if (handledColors.has(variant.color.toLowerCase())) continue;
    const matchedKey = Object.keys(colorQuantities).find(
      (k) => k.trim().toLowerCase() === variant.color.trim().toLowerCase()
    );
    const desiredQty = Math.max(
      0,
      Math.floor(Number((matchedKey ? colorQuantities[matchedKey] : colorQuantities[variant.color]) ?? 0))
    );
    if (desiredQty > 0) {
      addedForThisProductCount++;
      handledColors.add(variant.color.toLowerCase());
      const resolvedVariantProductId = variant.variantProductId || product.id;
      const resolvedSku = variant.productSku || cleanSku;
      const lineTotal = desiredQty * effectiveSellingPrice;
      nextCart.push({
        productId: resolvedVariantProductId,
        parentProductId: variant.parentProductId || parentProductId,
        variantProductId: resolvedVariantProductId,
        variantId:
          variant.variantId || `${resolvedVariantProductId}__${cleanSize}__${variant.color}`,
        productName: product.name,
        productSku: resolvedSku,
        productSKU: resolvedSku,
        mainImage: variant.imageUrl,
        productImageUrl: variant.imageUrl,
        colorImage: variant.imageUrl,
        selectedColor: variant.color,
        selectedSize: cleanSize,
        selectedVariant: `Size: ${cleanSize} | Color: ${variant.color}`,
        quantity: desiredQty,
        basePricePerUnitBdt: basePrice,
        sellingPricePerUnitBdt: effectiveSellingPrice,
        unitPrice: effectiveSellingPrice,
        unitAdminPriceBdt: basePrice,
        resellerPrice: basePrice,
        sellingPrice: effectiveSellingPrice,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt: desiredQty * (effectiveSellingPrice - basePrice),
        productCategorySnapshot: product.category,
      });
    }
  }

  // Also check if colorQuantities has any custom key not in colorVariants
  for (const [colorKey, rawQty] of Object.entries(colorQuantities)) {
    if (handledColors.has(colorKey.toLowerCase())) continue;
    const desiredQty = Math.max(0, Math.floor(Number(rawQty ?? 0)));
    if (desiredQty > 0) {
      addedForThisProductCount++;
      const exactImg = resolveProductColorVariantImage(product, colorKey, catalogProducts);
      const lineTotal = desiredQty * effectiveSellingPrice;
      nextCart.push({
        productId: product.id,
        parentProductId,
        variantProductId: product.id,
        variantId: `${product.id}__${cleanSize}__${colorKey}`,
        productName: product.name,
        productSku: cleanSku,
        productSKU: cleanSku,
        mainImage: exactImg,
        productImageUrl: exactImg,
        colorImage: exactImg,
        selectedColor: colorKey,
        selectedSize: cleanSize,
        selectedVariant: `Size: ${cleanSize} | Color: ${colorKey}`,
        quantity: desiredQty,
        basePricePerUnitBdt: basePrice,
        sellingPricePerUnitBdt: effectiveSellingPrice,
        unitPrice: effectiveSellingPrice,
        unitAdminPriceBdt: basePrice,
        resellerPrice: basePrice,
        sellingPrice: effectiveSellingPrice,
        itemTotalBdt: lineTotal,
        lineTotalBdt: lineTotal,
        itemGrossMarginBdt: desiredQty * (effectiveSellingPrice - basePrice),
        productCategorySnapshot: product.category,
      });
    }
  }

  // Safety fallback: if no color quantities matched and nextCart would be completely empty,
  // ensure at least 1 piece of the product's primary variant is added so ordering is never blocked.
  if (addedForThisProductCount === 0 && nextCart.length === 0) {
    const fallbackVariant = colorVariants[0];
    const fallbackColor = fallbackVariant?.color || product.availableColors?.[0] || 'Default';
    const fallbackImg =
      fallbackVariant?.imageUrl ||
      resolveProductColorVariantImage(product, fallbackColor, catalogProducts) ||
      product.mainImage ||
      product.imageUrl ||
      '';
    const resolvedVariantProductId = fallbackVariant?.variantProductId || product.id;
    const resolvedSku = fallbackVariant?.productSku || cleanSku;
    const lineTotal = 1 * effectiveSellingPrice;

    nextCart.push({
      productId: resolvedVariantProductId,
      parentProductId: fallbackVariant?.parentProductId || parentProductId,
      variantProductId: resolvedVariantProductId,
      variantId:
        fallbackVariant?.variantId || `${resolvedVariantProductId}__${cleanSize}__${fallbackColor}`,
      productName: product.name,
      productSku: resolvedSku,
      productSKU: resolvedSku,
      mainImage: fallbackImg,
      productImageUrl: fallbackImg,
      colorImage: fallbackImg,
      selectedColor: fallbackColor,
      selectedSize: cleanSize,
      selectedVariant: `Size: ${cleanSize} | Color: ${fallbackColor}`,
      quantity: 1,
      basePricePerUnitBdt: basePrice,
      sellingPricePerUnitBdt: effectiveSellingPrice,
      unitPrice: effectiveSellingPrice,
      unitAdminPriceBdt: basePrice,
      resellerPrice: basePrice,
      sellingPrice: effectiveSellingPrice,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt: 1 * (effectiveSellingPrice - basePrice),
      productCategorySnapshot: product.category,
    });
  }

  const deduped = deduplicateCartItems(nextCart);
  return saveCartItems(deduped);
}

/**
 * Updates quantity of a specific item by index.
 */
export function updateCartItemQuantity(index: number, quantity: number): OrderCartItem[] {
  const current = getCartItems();
  if (index < 0 || index >= current.length) return current;

  let updated: OrderCartItem[];
  if (quantity <= 0) {
    updated = current.filter((_, idx) => idx !== index);
  } else {
    updated = [...current];
    const item = updated[index];
    const lineTotal = quantity * item.sellingPricePerUnitBdt;
    updated[index] = {
      ...item,
      quantity,
      unitPrice: item.sellingPricePerUnitBdt,
      unitAdminPriceBdt: item.basePricePerUnitBdt,
      sellingPrice: item.sellingPricePerUnitBdt,
      resellerPrice: item.basePricePerUnitBdt,
      itemTotalBdt: lineTotal,
      lineTotalBdt: lineTotal,
      itemGrossMarginBdt: quantity * (item.sellingPricePerUnitBdt - item.basePricePerUnitBdt),
    };
  }

  return saveCartItems(updated);
}

/**
 * Updates variant (size, color, selling price) of a specific item in cart.
 * Also updates the variant image if catalogProduct is provided or if image fields are passed,
 * and deduplicates if another row already has the same productId + selectedSize + selectedColor.
 */
export function updateCartItemVariant(
  index: number,
  updates: Partial<OrderCartItem>,
  catalogProduct?: Partial<ProductItem> | null,
  catalogProducts?: ProductItem[]
): OrderCartItem[] {
  const current = getCartItems();
  if (index < 0 || index >= current.length) return current;

  const updated = [...current];
  const item = { ...updated[index], ...updates };
  const qty = Math.max(1, item.quantity || 1);
  const price = Math.max(item.basePricePerUnitBdt, item.sellingPricePerUnitBdt);
  const nextVariant =
    updates.selectedVariant ||
    `Size: ${item.selectedSize || 'Standard'} | Color: ${item.selectedColor || 'Default'}`;
  const nextVariantId =
    updates.variantId ||
    `${item.productId}__${item.selectedSize || 'Standard'}__${item.selectedColor || 'Default'}`;

  let resolvedImage =
    updates.colorImage ||
    updates.productImageUrl ||
    updates.mainImage ||
    item.colorImage ||
    item.productImageUrl ||
    item.mainImage ||
    '';

  if (catalogProduct && updates.selectedColor) {
    const colorImg = resolveProductColorVariantImage(
      catalogProduct,
      updates.selectedColor,
      catalogProducts
    );
    if (colorImg) {
      resolvedImage = colorImg;
    }
  }

  const lineTotal = qty * price;
  const nextItem: OrderCartItem = {
    ...item,
    parentProductId: item.parentProductId || item.productId,
    variantProductId: item.variantProductId || item.productId,
    variantId: nextVariantId,
    mainImage: resolvedImage,
    productImageUrl: resolvedImage,
    colorImage: resolvedImage,
    selectedVariant: nextVariant,
    quantity: qty,
    unitPrice: price,
    unitAdminPriceBdt: item.basePricePerUnitBdt,
    resellerPrice: item.basePricePerUnitBdt,
    sellingPrice: price,
    sellingPricePerUnitBdt: price,
    itemTotalBdt: lineTotal,
    lineTotalBdt: lineTotal,
    itemGrossMarginBdt: qty * (price - item.basePricePerUnitBdt),
  };

  // Check if another cart row at a different index now has the exact same productId + selectedSize + selectedColor
  const duplicateIdx = updated.findIndex(
    (other, idx) =>
      idx !== index &&
      other.productId === nextItem.productId &&
      other.selectedSize.trim().toLowerCase() === nextItem.selectedSize.trim().toLowerCase() &&
      other.selectedColor.trim().toLowerCase() === nextItem.selectedColor.trim().toLowerCase()
  );

  if (duplicateIdx >= 0) {
    const mergedQty = updated[duplicateIdx].quantity + nextItem.quantity;
    const mergedTotal = mergedQty * price;
    updated[duplicateIdx] = {
      ...nextItem,
      quantity: mergedQty,
      itemTotalBdt: mergedTotal,
      lineTotalBdt: mergedTotal,
      itemGrossMarginBdt: mergedQty * (price - nextItem.basePricePerUnitBdt),
    };
    updated.splice(index, 1);
  } else {
    updated[index] = nextItem;
  }

  return saveCartItems(updated);
}

/**
 * Removes an item by index from cart.
 */
export function removeFromCart(index: number): OrderCartItem[] {
  const current = getCartItems();
  const updated = current.filter((_, idx) => idx !== index);
  return saveCartItems(updated);
}

/**
 * Clears the entire cart.
 */
export function clearCart(): void {
  lastExplicitClearTimestamp = Date.now();
  saveCartItems([]);
}

/**
 * Subscribes to cart changes across components.
 */
export function subscribeToCart(callback: (items: OrderCartItem[]) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<OrderCartItem[]>;
    if (Array.isArray(custom.detail)) {
      callback(custom.detail);
    } else {
      callback(getCartItems());
    }
  };

  window.addEventListener(CART_EVENT_NAME, handler);
  // Also listen for storage events from other tabs
  const storageHandler = (e: StorageEvent) => {
    if (e.key === CART_STORAGE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        if (Array.isArray(parsed)) {
          const valid = parsed
            .filter((item) => item && typeof item.productId === 'string' && Number(item.quantity) > 0)
            .map((item) => normalizeCartItemShape(item));
          inMemoryCartCache =
            latestCatalogProductsCache.length > 0
              ? applyLiveCatalogToItems(valid, latestCatalogProductsCache)
              : valid;
          callback([...inMemoryCartCache]);
        }
      } catch {
        callback(getCartItems());
      }
    }
  };
  window.addEventListener('storage', storageHandler);

  return () => {
    window.removeEventListener(CART_EVENT_NAME, handler);
    window.removeEventListener('storage', storageHandler);
  };
}

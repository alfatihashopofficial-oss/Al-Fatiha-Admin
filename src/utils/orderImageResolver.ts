import { OrderCartItem, OrderRecord, ProductItem } from '../types/commerce';

/**
 * Validates whether a product/order image URL is a genuine, non-truncated,
 * renderable URL (Firebase Storage download URL, HTTPS asset, relative public asset,
 * or complete inline data:image URL).
 *
 * Rejects:
 * - Empty, null, undefined, or placeholder strings ('undefined', 'null')
 * - Temporary local device paths or blob URLs ('blob:', 'file:', 'filesystem:')
 * - Legacy truncated data:image URLs that were sliced at 1500 or 5000 characters
 */
export function isValidOrderImageUrl(url?: unknown): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null' || trimmed === '[object Object]') {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('blob:') ||
    lower.startsWith('file:') ||
    lower.startsWith('filesystem:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('content:') ||
    lower.startsWith('ph://')
  ) {
    return false;
  }

  // Check inline data URLs
  if (lower.startsWith('data:image/')) {
    // Legacy bug in orderSystemService.ts sliced data URLs at exactly 1500 chars
    // and firebaseClient.ts sliced at 5000 chars, corrupting base64 images.
    if (trimmed.length === 1500 || trimmed.length === 5000) {
      return false;
    }
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx === -1) return false;
    const header = trimmed.slice(0, commaIdx).toLowerCase();
    const payload = trimmed.slice(commaIdx + 1).trim();
    if (!header.includes(';base64') && !header.includes('svg')) {
      return false;
    }
    if (payload.length < 24) {
      return false;
    }
    return true;
  }

  // Standard Firebase Storage download URLs, HTTPS/HTTP URLs, or local public asset paths
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    trimmed.startsWith('/')
  ) {
    // Reject if a long signed URL was truncated at exactly 1500 characters
    if (trimmed.length === 1500) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Extracts the best valid image URL from a ProductItem record.
 */
export function extractValidProductImageUrl(
  product?: Partial<ProductItem> | null
): string {
  if (!product) return '';
  const candidates = [
    product.mainImage,
    product.imageUrl,
    ...(Array.isArray(product.additionalImages) ? product.additionalImages : []),
  ];
  for (const c of candidates) {
    if (isValidOrderImageUrl(c)) {
      return c.trim();
    }
  }
  return '';
}

/**
 * Compresses inline base64 `data:image/...` strings into a compact thumbnail
 * suitable for Firestore documents (which have a strict 1,048,576-byte total document limit).
 * Standard HTTPS/HTTP/relative URLs are returned verbatim.
 * Never slices a base64 string mid-stream; if a data URL cannot be compacted under maxChars,
 * returns '' so `resolveOrderItemProductImage` can cleanly fall back to live catalog lookup.
 */
export async function compactOrderImageForFirestore(
  imageUrl?: string | null,
  maxChars = 18000
): Promise<string> {
  if (!isValidOrderImageUrl(imageUrl)) return '';
  const trimmed = imageUrl.trim();

  if (!trimmed.toLowerCase().startsWith('data:image/')) {
    return trimmed.length <= 2048 ? trimmed : '';
  }

  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return '';
  }

  return new Promise<string>((resolve) => {
    let settled = false;
    const finish = (result: string) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    const timer = setTimeout(() => finish(''), 1500);
    const img = new Image();
    img.onload = () => {
      clearTimeout(timer);
      try {
        const srcW = img.naturalWidth || img.width || 200;
        const srcH = img.naturalHeight || img.height || 200;
        const attempts = [
          { maxDim: 200, quality: 0.6 },
          { maxDim: 150, quality: 0.52 },
          { maxDim: 110, quality: 0.45 },
        ];

        for (const { maxDim, quality } of attempts) {
          const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
          const targetW = Math.max(1, Math.round(srcW * scale));
          const targetH = Math.max(1, Math.round(srcH * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          if (compressed && compressed.length <= maxChars) {
            finish(compressed);
            return;
          }
        }
        finish('');
      } catch {
        finish('');
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish('');
    };
    img.src = trimmed;
  });
}

/**
 * Ensures an OrderRecord (and its cartItems array) is strictly within Firestore's
 * 1,048,576-byte document limit before calling batch.set / setDoc on `/orders/{orderId}`.
 * Eliminates multi-field base64 duplication and strips any oversized inline image strings.
 */
export function sanitizeOrderRecordForFirestore(orderDoc: OrderRecord): OrderRecord {
  const MAX_SINGLE_IMAGE_CHARS = 22000;
  const MAX_TOTAL_IMAGE_BUDGET_CHARS = 240000;
  let usedImageChars = 0;

  const capImage = (raw?: string | null): string => {
    if (!isValidOrderImageUrl(raw)) return '';
    const trimmed = raw.trim();
    if (!trimmed.toLowerCase().startsWith('data:image/')) {
      return trimmed.slice(0, 2048);
    }
    if (trimmed.length > MAX_SINGLE_IMAGE_CHARS) {
      return '';
    }
    if (usedImageChars + trimmed.length > MAX_TOTAL_IMAGE_BUDGET_CHARS) {
      return '';
    }
    usedImageChars += trimmed.length;
    return trimmed;
  };

  const rawItems = Array.isArray(orderDoc.cartItems) ? orderDoc.cartItems : [];
  const multipleItems = rawItems.length > 1;

  const safeCartItems: OrderCartItem[] = rawItems.map((item) => {
    const candidate = item.colorImage || item.productImageUrl || item.mainImage || '';
    const safeImg = capImage(candidate);
    const isDataUri = safeImg.toLowerCase().startsWith('data:image/');
    // When storing inline data:image/ thumbnails across multiple cart items, store the data URI
    // once in `productImageUrl` (and `colorImage` if single item) rather than triplicating it.
    return {
      ...item,
      productImageUrl: safeImg,
      colorImage: isDataUri && multipleItems ? '' : safeImg,
      mainImage: isDataUri ? '' : safeImg,
    };
  });

  const primaryCandidate =
    safeCartItems[0]?.productImageUrl ||
    orderDoc.productImageUrl ||
    orderDoc.mainImageSnapshot ||
    '';
  const safePrimaryImg = capImage(primaryCandidate);
  const isPrimaryDataUri = safePrimaryImg.toLowerCase().startsWith('data:image/');

  const safeProofUrl =
    orderDoc.deliveryChargeProofUrl &&
    !orderDoc.deliveryChargeProofUrl.toLowerCase().startsWith('data:image/')
      ? orderDoc.deliveryChargeProofUrl.slice(0, 450)
      : '';

  return {
    ...orderDoc,
    productImageUrl: safePrimaryImg,
    mainImageSnapshot: isPrimaryDataUri ? '' : safePrimaryImg,
    deliveryChargeProofUrl: safeProofUrl,
    cartItems: safeCartItems,
  };
}

export interface ProductColorVariantInfo {
  variantId: string;
  parentProductId: string;
  variantProductId: string;
  productName?: string;
  productSku?: string;
  sku?: string;
  color: string;
  imageUrl: string;
  galleryImages: string[];
  index: number;
}

/**
 * Resolves the explicit parent product ID or product group ID for a product.
 * Falls back to the product's own ID when no parent/group link is defined.
 */
export function resolveParentProductId(product?: Partial<ProductItem> | null): string {
  if (!product) return '';
  const explicitParent =
    (typeof product.parentProductId === 'string' && product.parentProductId.trim()) ||
    (typeof product.productGroupId === 'string' && product.productGroupId.trim()) ||
    '';
  if (explicitParent) return explicitParent;
  return String(product.id || 'product').trim();
}

/**
 * Extracts the variants of a single ProductItem document.
 */
function extractSingleProductDocumentVariants(
  product: Partial<ProductItem>,
  parentIdOverride?: string,
  startIndex = 0
): ProductColorVariantInfo[] {
  const collectedColors: string[] = [];
  const addColor = (c: unknown) => {
    if (typeof c === 'string') {
      const parts = c.split(/[,|\n\r]+/).map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        if (!collectedColors.some((existing) => existing.toLowerCase() === p.toLowerCase())) {
          collectedColors.push(p);
        }
      }
    }
  };

  // 1. Check explicit colorVariants array on product
  if (Array.isArray(product.colorVariants)) {
    for (const v of product.colorVariants) {
      if (v && typeof v.color === 'string' && v.color.trim()) {
        addColor(v.color.trim());
      }
    }
  }

  // 2. Check explicit colorImages map on product
  if (product.colorImages && typeof product.colorImages === 'object') {
    for (const key of Object.keys(product.colorImages)) {
      if (key && key.trim()) {
        addColor(key.trim());
      }
    }
  }

  // 3. Check availableColors (array or comma-separated string)
  if (Array.isArray(product.availableColors)) {
    for (const c of product.availableColors) {
      addColor(c);
    }
  } else if (typeof product.availableColors === 'string') {
    addColor(product.availableColors);
  }

  // 4. Check legacy product.colors (array or comma-separated string)
  const legacyColors = (product as unknown as Record<string, unknown>)?.colors;
  if (Array.isArray(legacyColors)) {
    for (const c of legacyColors) {
      addColor(c);
    }
  } else if (typeof legacyColors === 'string') {
    addColor(legacyColors);
  }

  // 5. Check product.variants
  const rawVariants = (product as unknown as Record<string, unknown>)?.variants;
  if (Array.isArray(rawVariants)) {
    for (const v of rawVariants) {
      if (
        v &&
        typeof v === 'object' &&
        'color' in v &&
        typeof (v as { color: unknown }).color === 'string'
      ) {
        addColor((v as { color: string }).color);
      }
    }
  }

  // Filter out placeholder colors like 'Default', 'Standard', 'N/A' IF we have real colors
  let colors = collectedColors.filter((c) => {
    const lower = c.trim().toLowerCase();
    return lower !== 'default' && lower !== 'standard' && lower !== 'n/a' && lower !== 'none';
  });

  // Gather all valid stored images for this product in exact order: mainImage first, then additionalImages, then variant images
  const orderedImages: string[] = [];
  if (isValidOrderImageUrl(product.mainImage)) {
    orderedImages.push(product.mainImage.trim());
  } else if (isValidOrderImageUrl(product.imageUrl)) {
    orderedImages.push(product.imageUrl.trim());
  }

  if (Array.isArray(product.additionalImages)) {
    for (const img of product.additionalImages) {
      if (isValidOrderImageUrl(img)) {
        const trimmed = img.trim();
        if (!orderedImages.includes(trimmed)) {
          orderedImages.push(trimmed);
        }
      }
    }
  }

  if (Array.isArray(product.colorVariants)) {
    for (const v of product.colorVariants) {
      if (v && isValidOrderImageUrl(v.imageUrl)) {
        const trimmed = v.imageUrl.trim();
        if (!orderedImages.includes(trimmed)) {
          orderedImages.push(trimmed);
        }
      }
    }
  }

  if (product.colorImages && typeof product.colorImages === 'object') {
    for (const img of Object.values(product.colorImages)) {
      if (isValidOrderImageUrl(img)) {
        const trimmed = img.trim();
        if (!orderedImages.includes(trimmed)) {
          orderedImages.push(trimmed);
        }
      }
    }
  }

  // Fallback if deduplication left fewer images than additionalImages array had
  const allValidGallery: string[] = [
    ...(isValidOrderImageUrl(product.mainImage)
      ? [product.mainImage.trim()]
      : isValidOrderImageUrl(product.imageUrl)
        ? [product.imageUrl.trim()]
        : []),
    ...(Array.isArray(product.additionalImages)
      ? product.additionalImages.filter(isValidOrderImageUrl).map((u) => u.trim())
      : []),
  ];

  const primaryFallback = orderedImages[0] || allValidGallery[0] || '';
  const productId = String(product.id || 'product').trim();
  const parentProductId = parentIdOverride || resolveParentProductId(product);
  const productName = typeof product.name === 'string' ? product.name.trim() : '';
  const productSku = typeof product.sku === 'string' ? product.sku.trim() : '';

  if (colors.length === 0) {
    if (collectedColors.length > 0 && orderedImages.length <= 1) {
      colors = collectedColors;
    } else if (orderedImages.length > 1) {
      // Backward-compatible support for Admin-published products where multiple variant images
      // (mainImage + additionalImages) were uploaded under the parent product without text color tags
      colors = orderedImages.map((_, idx) => `Variant ${idx + 1}`);
    } else {
      colors = ['Default'];
    }
  }

  return colors.map((color, idx) => {
    const globalIdx = startIndex + idx;
    // 1. Check explicit colorVariants array on product
    const explicitVariant = Array.isArray(product.colorVariants)
      ? product.colorVariants.find(
          (v) => v && v.color && v.color.trim().toLowerCase() === color.toLowerCase()
        )
      : undefined;
    if (explicitVariant && isValidOrderImageUrl(explicitVariant.imageUrl)) {
      const primaryImg = explicitVariant.imageUrl.trim();
      const extraGallery = Array.isArray(explicitVariant.additionalImages)
        ? explicitVariant.additionalImages.filter(isValidOrderImageUrl).map((u) => u.trim())
        : [];
      const galleryImages = Array.from(new Set([primaryImg, ...extraGallery]));
      return {
        variantId:
          explicitVariant.variantId ||
          `${productId}__color_${idx}_${encodeURIComponent(color)}`,
        parentProductId: explicitVariant.parentProductId || parentProductId,
        variantProductId: explicitVariant.variantProductId || productId,
        productName,
        productSku: explicitVariant.sku || productSku,
        sku: explicitVariant.sku || productSku,
        color,
        imageUrl: primaryImg,
        galleryImages,
        index: globalIdx,
      };
    }

    // 2. Check explicit colorImages map on product
    const explicitMapImg =
      product.colorImages?.[color] ||
      (product.colorImages &&
        Object.entries(product.colorImages).find(
          ([k]) => k.trim().toLowerCase() === color.toLowerCase()
        )?.[1]);
    if (isValidOrderImageUrl(explicitMapImg)) {
      const primaryImg = explicitMapImg.trim();
      return {
        variantId: `${productId}__color_${idx}_${encodeURIComponent(color)}`,
        parentProductId,
        variantProductId: productId,
        productName,
        productSku,
        sku: productSku,
        color,
        imageUrl: primaryImg,
        galleryImages: [primaryImg],
        index: globalIdx,
      };
    }

    // 3. Map by color index to the product's stored images
    const mappedImage =
      orderedImages[idx] ||
      allValidGallery[idx] ||
      (orderedImages.length > 0 ? orderedImages[idx % orderedImages.length] : primaryFallback);

    // If this is a single-color product with multiple gallery angles, expose all gallery images on the variant
    const galleryImages =
      colors.length === 1 && orderedImages.length > 1
        ? orderedImages
        : mappedImage
          ? [mappedImage]
          : [];

    return {
      variantId: `${productId}__color_${idx}_${encodeURIComponent(color)}`,
      parentProductId,
      variantProductId: productId,
      productName,
      productSku,
      sku: productSku,
      color,
      imageUrl: mappedImage,
      galleryImages,
      index: globalIdx,
    };
  });
}

/**
 * Builds the structured list of available color variants for a product (and any sibling
 * products explicitly linked by `parentProductId` or `productGroupId`), mapping each
 * variant to its exact Admin-uploaded product image.
 *
 * - Never groups unrelated products merely by similar names or prices.
 * - Uses explicit `parentProductId` / `productGroupId` when sibling documents exist in `catalogProducts`.
 * - Supports `colorVariants`, `colorImages`, `availableColors`, and multi-image parent products.
 */
export function getProductColorVariants(
  product?: Partial<ProductItem> | null,
  catalogProducts?: ProductItem[]
): ProductColorVariantInfo[] {
  if (!product) return [];

  const targetId = String(product.id || '').trim();
  const explicitGroupKey =
    (typeof product.parentProductId === 'string' && product.parentProductId.trim()) ||
    (typeof product.productGroupId === 'string' && product.productGroupId.trim()) ||
    '';

  // Identify sibling products ONLY via explicit parentProductId / productGroupId relationship
  if (Array.isArray(catalogProducts) && catalogProducts.length > 0 && (explicitGroupKey || targetId)) {
    const groupId = explicitGroupKey || targetId;
    const siblingProducts = catalogProducts.filter((cand) => {
      if (!cand) return false;
      const candId = String(cand.id || '').trim();
      const candParent =
        (typeof cand.parentProductId === 'string' && cand.parentProductId.trim()) ||
        (typeof cand.productGroupId === 'string' && cand.productGroupId.trim()) ||
        '';
      if (explicitGroupKey) {
        return candId === explicitGroupKey || candParent === explicitGroupKey;
      }
      return candId === targetId || candParent === targetId;
    });

    if (siblingProducts.length > 1) {
      // Order so the clicked product's variants appear first or in deterministic group order
      const orderedSiblings = [
        product,
        ...siblingProducts.filter((s) => s.id !== product.id),
      ];
      const aggregated: ProductColorVariantInfo[] = [];
      const seenColors = new Set<string>();

      for (const sib of orderedSiblings) {
        const sibVariants = extractSingleProductDocumentVariants(
          sib,
          groupId,
          aggregated.length
        );
        for (const v of sibVariants) {
          // If a sibling had no named color ('Default' or 'Variant 1'), derive a distinct label from its color or SKU/name suffix
          let effectiveColor = v.color;
          if (
            (effectiveColor === 'Default' || effectiveColor === 'Variant 1') &&
            sibVariants.length === 1
          ) {
            const sibColors = (sib.availableColors || []).filter(Boolean);
            if (sibColors.length > 0) {
              effectiveColor = sibColors[0];
            } else {
              effectiveColor = `Variant ${aggregated.length + 1}`;
            }
          }
          const lowerKey = `${effectiveColor.toLowerCase()}__${v.variantProductId}`;
          if (seenColors.has(lowerKey)) continue;
          seenColors.add(lowerKey);

          // Ensure color label is unique across aggregated sibling variants
          let uniqueColorLabel = effectiveColor;
          if (
            aggregated.some(
              (existing) => existing.color.toLowerCase() === uniqueColorLabel.toLowerCase()
            )
          ) {
            uniqueColorLabel = `${effectiveColor} (${sib.sku || aggregated.length + 1})`;
          }

          aggregated.push({
            ...v,
            color: uniqueColorLabel,
            parentProductId: groupId,
            variantProductId: String(sib.id || product.id || 'product'),
            index: aggregated.length,
          });
        }
      }

      if (aggregated.length > 0) {
        return aggregated;
      }
    }
  }

  return extractSingleProductDocumentVariants(product);
}

/**
 * Resolves the exact variant image URL for a given product and selected color.
 */
export function resolveProductColorVariantImage(
  product?: Partial<ProductItem> | null,
  selectedColor?: string | null,
  catalogProducts?: ProductItem[]
): string {
  if (!product) return '';
  const variants = getProductColorVariants(product, catalogProducts);
  if (variants.length === 0) return extractValidProductImageUrl(product);

  const normalizedTarget = String(selectedColor || '').trim().toLowerCase();
  if (normalizedTarget) {
    const matched = variants.find((v) => v.color.trim().toLowerCase() === normalizedTarget);
    if (matched && isValidOrderImageUrl(matched.imageUrl)) {
      return matched.imageUrl;
    }
  }

  return variants[0].imageUrl || extractValidProductImageUrl(product);
}

/**
 * Builds a clean human-readable variant summary string from size and color or item object.
 */
export function formatSelectedVariant(
  selectedSizeOrItem?:
    | string
    | (Partial<OrderCartItem> & {
        selectedSize?: string;
        selectedColor?: string;
        selectedVariant?: string;
      }),
  selectedColor?: string,
  explicitVariant?: string
): string {
  if (selectedSizeOrItem && typeof selectedSizeOrItem === 'object') {
    const it = selectedSizeOrItem;
    if (it.selectedVariant && typeof it.selectedVariant === 'string' && it.selectedVariant.trim()) {
      return it.selectedVariant.trim();
    }
    const size = (it.selectedSize || 'Standard').trim();
    const color = (it.selectedColor || 'Default').trim();
    return `Size: ${size} | Color: ${color}`;
  }

  if (explicitVariant && explicitVariant.trim()) {
    return explicitVariant.trim();
  }
  const size = (selectedSizeOrItem || 'Standard').trim();
  const color = (selectedColor || 'Default').trim();
  return `Size: ${size} | Color: ${color}`;
}

export interface ResolvedOrderProductImage {
  /** Primary image URL to display (either permanent order snapshot or catalog fallback for legacy orders) */
  imageUrl: string;
  /** Secondary fallback URL for the exact same productId in case the snapshot URL fails at runtime */
  fallbackUrl: string;
  /** Direct URL alias for convenient consumption */
  url: string;
  /** How the image was resolved */
  source: 'order_snapshot' | 'catalog_lookup' | 'unavailable';
}

/**
 * Resolves the exact product image for an ordered item:
 * Supports both named object `{ item, order, catalogProducts, demoProducts }`
 * and positional parameters `(item, order, catalogProducts, demoProducts)`.
 * Safely guards against undefined/null inputs.
 */
export function resolveOrderItemProductImage(
  paramsOrItem?:
    | (Partial<OrderCartItem> & {
        imageUrl?: string;
        mainImage?: string;
        productImageUrl?: string;
        colorImage?: string;
      })
    | {
        item?: (Partial<OrderCartItem> & {
          imageUrl?: string;
          mainImage?: string;
          productImageUrl?: string;
          colorImage?: string;
        }) | null;
        order?: (Partial<OrderRecord> & { imageUrl?: string; productImage?: string }) | null;
        catalogProducts?: ProductItem[];
        demoProducts?: ProductItem[];
      }
    | null,
  orderArg?: (Partial<OrderRecord> & { imageUrl?: string; productImage?: string }) | null,
  catalogProductsArg?: ProductItem[],
  demoProductsArg?: ProductItem[]
): ResolvedOrderProductImage {
  let item: Partial<OrderCartItem> & {
    imageUrl?: string;
    mainImage?: string;
    productImageUrl?: string;
    colorImage?: string;
  } = {};
  let order: (Partial<OrderRecord> & { imageUrl?: string; productImage?: string }) | null = null;
  let catalogProducts: ProductItem[] = [];
  let demoProducts: ProductItem[] = [];

  if (paramsOrItem && typeof paramsOrItem === 'object' && 'item' in paramsOrItem) {
    // Called as: resolveOrderItemProductImage({ item, order, catalogProducts, demoProducts })
    item = paramsOrItem.item || {};
    order = paramsOrItem.order || null;
    catalogProducts = paramsOrItem.catalogProducts || [];
    demoProducts = paramsOrItem.demoProducts || [];
  } else if (paramsOrItem && typeof paramsOrItem === 'object') {
    // Called as positional: resolveOrderItemProductImage(item, order, catalogProducts, demoProducts)
    item = (paramsOrItem as Partial<OrderCartItem> & {
      imageUrl?: string;
      mainImage?: string;
      productImageUrl?: string;
      colorImage?: string;
    }) || {};
    order = orderArg || null;
    catalogProducts = catalogProductsArg || [];
    demoProducts = demoProductsArg || [];
  } else {
    order = orderArg || null;
  }

  const targetProductId = String(
    item?.variantProductId || item?.productId || item?.parentProductId || order?.productId || ''
  ).trim();
  const targetColor = String(item?.selectedColor || order?.selectedColor || '').trim();

  // 1. Item-level snapshot candidates (exact color variant snapshot takes highest priority)
  const itemSnapshotCandidates: unknown[] = [
    item?.colorImage,
    item?.productImageUrl,
    item?.mainImage,
    item?.imageUrl,
  ];

  // 2. Look up the exact product by productId in the catalog (for color-variant lookup or runtime fallback)
  let catalogImageUrl = '';
  if (targetProductId) {
    const matchedCatalogProduct = catalogProducts.find(
      (p) =>
        p.id === targetProductId ||
        p.id === item?.productId ||
        p.id === item?.parentProductId
    );
    if (matchedCatalogProduct) {
      catalogImageUrl = resolveProductColorVariantImage(
        matchedCatalogProduct,
        targetColor,
        catalogProducts
      );
    }
  }

  // 3. Order-level snapshot candidates ONLY if this item has no item-level snapshot AND
  // matches the parent order's primary productId AND color (or single-item order).
  const isSingleItemOrder = !order?.cartItems || order.cartItems.length <= 1;
  const matchesParentProductAndColor =
    (Boolean(targetProductId && order?.productId && targetProductId === order.productId) &&
      (!targetColor || !order?.selectedColor || targetColor === order.selectedColor)) ||
    isSingleItemOrder;

  if (matchesParentProductAndColor && order) {
    itemSnapshotCandidates.push(
      order.productImageUrl,
      order.mainImageSnapshot,
      order.imageUrl,
      order.productImage
    );
  }

  let validSnapshotUrl = '';
  for (const candidate of itemSnapshotCandidates) {
    if (isValidOrderImageUrl(candidate)) {
      validSnapshotUrl = candidate.trim();
      break;
    }
  }

  if (validSnapshotUrl) {
    return {
      imageUrl: validSnapshotUrl,
      fallbackUrl:
        catalogImageUrl && catalogImageUrl !== validSnapshotUrl ? catalogImageUrl : '',
      url: validSnapshotUrl,
      source: 'order_snapshot',
    };
  }

  if (catalogImageUrl) {
    return {
      imageUrl: catalogImageUrl,
      fallbackUrl: '',
      url: catalogImageUrl,
      source: 'catalog_lookup',
    };
  }

  return {
    imageUrl: '',
    fallbackUrl: '',
    url: '',
    source: 'unavailable',
  };
}


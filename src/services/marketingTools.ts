import { ProductItem, StoreSettingsConfig } from '../types/commerce';
import { formatBdtPrice } from './firebaseArchitecture';

/**
 * Universal clipboard copy helper with fallback for Android webviews
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  // Modern Async Clipboard API
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  // Fallback for mobile WebViews and older Android browsers
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    textArea.setAttribute('readonly', '');
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    document.body.removeChild(textArea);
    return successful;
  } catch {
    return false;
  }
}

/**
 * Copy complete product title
 */
export async function copyProductTitle(
  product: ProductItem
): Promise<{ success: boolean; text: string }> {
  const text = (product.name || '').trim();
  const success = await copyTextToClipboard(text);
  return { success, text };
}

/**
 * Copy complete product description with preserved line breaks and mixed Bangla/English support
 */
export async function copyProductDescription(
  product: ProductItem
): Promise<{ success: boolean; text: string }> {
  const text = (
    product.description ||
    product.bengaliDescription ||
    product.englishDescription ||
    product.shortDescription ||
    ''
  ).trim();

  const success = await copyTextToClipboard(text);
  return { success, text };
}

/**
 * Copy full formatted Facebook/WhatsApp reseller marketing post
 */
export async function copyFullMarketingPost(
  product: ProductItem,
  storeSettings?: StoreSettingsConfig
): Promise<{ success: boolean; text: string }> {
  const desc = (
    product.description ||
    product.bengaliDescription ||
    product.englishDescription ||
    product.shortDescription ||
    ''
  ).trim();

  const insideFee = storeSettings?.insideDhakaDeliveryFeeBdt ?? 60;
  const outsideFee = storeSettings?.outsideDhakaDeliveryFeeBdt ?? 120;

  const validSizes = (product.availableSizes || []).filter(
    (s) => s && s.toLowerCase() !== 'default' && s.toLowerCase() !== 'standard' && s.toLowerCase() !== 'n/a'
  );
  const validColors = (product.availableColors || []).filter(
    (c) => c && c.toLowerCase() !== 'default' && c.toLowerCase() !== 'standard' && c.toLowerCase() !== 'n/a'
  );

  const parts: string[] = [
    `🔥 ${product.name}`,
    `📦 কোড / SKU: ${product.sku}`,
    `💰 বিক্রয়মূল্য: ${formatBdtPrice(product.suggestedCustomerPriceBdt)}`,
  ];

  if (validSizes.length > 0) {
    parts.push(`📏 সাইজ: ${validSizes.join(', ')}`);
  }

  if (validColors.length > 0) {
    parts.push(`🎨 কালার: ${validColors.join(', ')}`);
  }

  if (desc) {
    parts.push(`\n📝 বিস্তারিত বিবরণ:\n${desc}`);
  }

  parts.push(
    `\n🚚 হোম ডেলিভারি: ঢাকা সিটির ভেতরে ৳${insideFee}, ঢাকার বাইরে ৳${outsideFee}`,
    `💵 সারা বাংলাদেশে ক্যাশ অন ডেলিভারি (COD) সুবিধা রয়েছে। পণ্য হাতে পেয়ে মূল্য পরিশোধ করুন!`
  );

  const fullText = parts.join('\n');
  const success = await copyTextToClipboard(fullText);
  return { success, text: fullText };
}

/**
 * Convert data URL to Blob
 */
function dataUrlToBlob(dataUrl: string): Blob {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Sanitize filename for Android and desktop download
 */
export function sanitizeFilename(name: string, ext = 'jpg'): string {
  const safe = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);
  return `${safe || 'product'}.${ext}`;
}

/**
 * Download a single product image directly to device (Android & Desktop compatible)
 */
export async function downloadSingleImage(
  imageUrl: string,
  filename: string
): Promise<{ success: boolean; error?: string }> {
  if (!imageUrl) {
    return { success: false, error: 'কোনো ইমেজ ইউআরএল পাওয়া যায়নি।' };
  }

  try {
    // 1. Data URLs (base64)
    if (imageUrl.startsWith('data:')) {
      const blob = dataUrlToBlob(imageUrl);
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      return { success: true };
    }

    // 2. Remote HTTP/HTTPS URLs (Firebase Storage / CDN)
    try {
      const response = await fetch(imageUrl, { mode: 'cors' });
      if (response.ok) {
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
        return { success: true };
      }
    } catch {
      // CORS fetch failed, fallback to direct anchor click
    }

    // 3. Fallback direct download link
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'ছবি ডাউনলোড করতে সমস্যা হয়েছে।',
    };
  }
}

/**
 * Download all images of a product sequentially with progress feedback
 */
export async function downloadAllProductImages(
  product: ProductItem,
  onProgress?: (current: number, total: number) => void
): Promise<{ successfulCount: number; totalCount: number }> {
  const images = [
    product.mainImage || product.imageUrl,
    ...(product.additionalImages || []),
  ].filter(Boolean);

  // De-duplicate URLs
  const uniqueImages = Array.from(new Set(images));
  const total = uniqueImages.length;

  if (total === 0) {
    return { successfulCount: 0, totalCount: 0 };
  }

  let successfulCount = 0;
  const baseName = sanitizeFilename(`${product.sku}-${product.name}`.slice(0, 30), '');

  for (let i = 0; i < total; i++) {
    const imgUrl = uniqueImages[i];
    const filename = `${baseName}_img${i + 1}.jpg`;

    if (onProgress) {
      onProgress(i + 1, total);
    }

    const res = await downloadSingleImage(imgUrl, filename);
    if (res.success) {
      successfulCount++;
    }

    // Small delay between multiple downloads to avoid mobile browser pop-up blocking
    if (i < total - 1) {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  return { successfulCount, totalCount: total };
}

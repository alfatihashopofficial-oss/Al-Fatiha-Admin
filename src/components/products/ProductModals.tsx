import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileText,
  Flag,
  Heart,
  Info,
  Loader2,
  Lock,
  Minus,
  PackageCheck,
  Palette,
  Plus,
  Share2,
  ShoppingBag,
  Star,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  DeliveryZoneType,
  KnownRoutePath,
  OrderCartItem,
  OrderRecord,
  PendingOrderIntent,
  ProductItem,
  ReviewRecord,
  StoreSettingsConfig,
  UserDeliveryProfile,
} from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import {
  addToCart,
  getCartItems,
  syncProductColorQuantitiesToCart,
  upsertCartItem,
} from '../../services/cartService';
import {
  getProductColorVariants,
  resolveProductColorVariantImage,
} from '../../utils/orderImageResolver';
import { BANGLADESH_DISTRICTS } from '../../services/demoCatalogData';
import {
  BD_MOBILE_REGEX,
  calculateOrderPricingBreakdown,
  createOrderWithHistory,
  saveUserDeliveryProfile,
} from '../../services/firebaseClient';
import {
  deleteOwnCustomerReview,
  isGenuineAdminProduct,
  reportCustomerReview,
  submitCustomerReview,
  updateOwnCustomerReview,
} from '../../services/adminService';
import { SmartImage } from '../common/SmartImage';
import { EmailVerificationBanner } from '../views/AuthAndProfileViews';
import {
  copyFullMarketingPost,
  copyProductDescription,
  copyProductTitle,
  downloadSingleImage,
  sanitizeFilename,
} from '../../services/marketingTools';
import { ResellerOrderingFlow } from '../orders/ResellerOrderingFlow';

interface ProductDetailsModalProps {
  product: ProductItem | null;
  catalogProducts?: ProductItem[];
  onClose: () => void;
  onProceedToOrder: (intent: PendingOrderIntent) => void;
  reviews?: ReviewRecord[];
  authSession?: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  userOrders?: OrderRecord[];
  isFavorite?: boolean;
  onToggleFavorite?: (product: ProductItem) => void;
  onRequestImageDownload?: (product: ProductItem) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
  storeSettings?: StoreSettingsConfig;
  onNavigate?: (path: KnownRoutePath) => void;
}

export const ProductDetailsModal: React.FC<ProductDetailsModalProps> = ({
  product,
  catalogProducts,
  onClose,
  onProceedToOrder,
  reviews = [],
  authSession,
  userProfile,
  userOrders = [],
  isFavorite = false,
  onToggleFavorite,
  onRequestImageDownload,
  onShowToast,
  storeSettings,
  onNavigate,
}) => {
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [colorQuantities, setColorQuantities] = useState<Record<string, number>>({});
  const [hasCustomizedMultiColor, setHasCustomizedMultiColor] = useState(false);
  const [resellerSellingPrice, setResellerSellingPrice] = useState<string>('');

  const safeCatalogProducts = useMemo(
    () => (catalogProducts || []).filter(isGenuineAdminProduct),
    [catalogProducts]
  );

  const colorVariants = useMemo(
    () => (product && isGenuineAdminProduct(product) ? getProductColorVariants(product, safeCatalogProducts) : []),
    [product, safeCatalogProducts]
  );

  useEffect(() => {
    if (product) {
      const variants = getProductColorVariants(product, catalogProducts);
      const firstColor = variants[0]?.color || 'Default';

      const validSizes = (product.availableSizes || []).filter(Boolean);
      const hasRealSizes =
        validSizes.length > 0 &&
        !(
          validSizes.length === 1 &&
          (validSizes[0].toLowerCase() === 'default' ||
            validSizes[0].toLowerCase() === 'standard' ||
            validSizes[0].toLowerCase() === 'n/a')
        );
      const defaultSize = hasRealSizes ? validSizes[0] : validSizes[0] || 'Standard';
      setSelectedSize(defaultSize);

      // Check if this product already has color quantities in cart
      const parentId =
        product.parentProductId || product.productGroupId || product.id;
      const variantProductIds = new Set(variants.map((v) => v.variantProductId));
      const existingCartForProduct = getCartItems().filter(
        (item) =>
          item.productId === product.id ||
          item.parentProductId === parentId ||
          variantProductIds.has(item.productId)
      );

      const initialMap: Record<string, number> = {};
      for (const v of variants) {
        initialMap[v.color] = 0;
      }

      if (existingCartForProduct.length > 0) {
        for (const item of existingCartForProduct) {
          const matchedVariant = variants.find(
            (v) => v.color.trim().toLowerCase() === item.selectedColor.trim().toLowerCase()
          );
          const targetKey = matchedVariant ? matchedVariant.color : item.selectedColor;
          initialMap[targetKey] = (initialMap[targetKey] || 0) + item.quantity;
        }
        const matchedTotal = variants.reduce(
          (sum, v) => sum + Math.max(0, initialMap[v.color] || 0),
          0
        );
        if (matchedTotal <= 0) {
          initialMap[firstColor] = Math.max(1, existingCartForProduct[0]?.quantity || 1);
        }
        const firstSelectedInCart =
          variants.find(
            (v) =>
              v.color.trim().toLowerCase() ===
              (existingCartForProduct[0]?.selectedColor || '').trim().toLowerCase()
          )?.color || firstColor;
        setSelectedColor(firstSelectedInCart);
        if (existingCartForProduct[0]?.selectedSize) {
          setSelectedSize(existingCartForProduct[0].selectedSize);
        }
        setHasCustomizedMultiColor(
          existingCartForProduct.length > 1 || existingCartForProduct[0].quantity > 1
        );
        setResellerSellingPrice(
          String(
            existingCartForProduct[0]?.sellingPricePerUnitBdt ||
              product.suggestedCustomerPriceBdt ||
              product.resellerBasePriceBdt ||
              0
          )
        );
      } else {
        initialMap[firstColor] = 1;
        setSelectedColor(firstColor);
        setHasCustomizedMultiColor(false);
        setResellerSellingPrice(
          String(product.suggestedCustomerPriceBdt || product.resellerBasePriceBdt || 0)
        );
      }

      setColorQuantities(initialMap);
    }
  }, [product, catalogProducts]);

  useEffect(() => {
    if (!product) {
      document.body.style.overflow = '';
      return;
    }
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        document.body.style.overflow = '';
        onClose();
      }
    };
    const handlePopState = () => {
      document.body.style.overflow = '';
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [product, onClose]);

  if (!product || !isGenuineAdminProduct(product)) return null;

  const galleryImages = [
    product.mainImage || product.imageUrl,
    ...(product.additionalImages || []),
  ].filter(Boolean);

  const activeColorVariant =
    colorVariants.find((v) => v.color === selectedColor) || colorVariants[0];
  const activeMainImageUrl =
    activeColorVariant?.imageUrl ||
    resolveProductColorVariantImage(product, selectedColor, catalogProducts) ||
    galleryImages[0] ||
    product.imageUrl;

  const isOutOfStock =
    product.stockStatus === 'out_of_stock' || product.stockQuantity <= 0;
  const maxQty = Math.max(1, Math.min(50, product.stockQuantity));
  const unitSuggestedMargin =
    product.suggestedCustomerPriceBdt - product.resellerBasePriceBdt;

  const selectedColorEntries = colorVariants.filter(
    (v) => (colorQuantities[v.color] || 0) > 0
  );
  const totalSelectedQuantity = colorVariants.reduce(
    (sum, v) => sum + Math.max(0, colorQuantities[v.color] || 0),
    0
  );

  const handleSelectColorThumbnail = (color: string) => {
    setSelectedColor(color);
    setColorQuantities((prev) => {
      const currentTotal = Object.values(prev).reduce((a, b) => a + Math.max(0, b || 0), 0);
      const activeColorsCount = Object.values(prev).filter((q) => (q || 0) > 0).length;
      // If user hasn't customized multi-color quantities yet (single color with qty 1),
      // switching color thumbnail moves the 1 piece selection to the clicked color.
      if (!hasCustomizedMultiColor && activeColorsCount <= 1 && currentTotal <= 1) {
        const next: Record<string, number> = {};
        for (const v of colorVariants) {
          next[v.color] = v.color === color ? 1 : 0;
        }
        return next;
      }
      // If total is 0, set clicked color to 1
      if (currentTotal === 0) {
        return { ...prev, [color]: 1 };
      }
      return prev;
    });
  };

  const handleAdjustColorQuantity = (color: string, delta: number) => {
    setSelectedColor(color);
    setHasCustomizedMultiColor(true);
    setColorQuantities((prev) => {
      const currentQty = Math.max(0, prev[color] || 0);
      const nextQty = Math.max(0, Math.min(maxQty, currentQty + delta));
      return {
        ...prev,
        [color]: nextQty,
      };
    });
  };

  const buildEffectiveColorQuantities = (): Record<string, number> => {
    if (totalSelectedQuantity > 0) {
      return colorQuantities;
    }
    const matchedVariantColor = colorVariants.find(
      (v) => v.color.trim().toLowerCase() === (selectedColor || '').trim().toLowerCase()
    )?.color;
    const fallbackColor = matchedVariantColor || colorVariants[0]?.color || selectedColor || 'Default';
    return {
      ...colorQuantities,
      [fallbackColor]: 1,
    };
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-product-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full overflow-hidden max-h-[92dvh] sm:max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3 bg-[#FFFBEB] border-b border-amber-200/80 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap text-xs text-slate-600 min-w-0">
            <span className="font-semibold text-[#064E3B]">{product.category}</span>
            <span aria-hidden="true">·</span>
            <span>{product.subcategory}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-price font-semibold">{product.sku}</span>
            {product.isSampleDemo && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-800 font-semibold">
                  Sample Demo Product
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onToggleFavorite && product && (
              <button
                type="button"
                onClick={() => onToggleFavorite(product)}
                title={isFavorite ? 'ফেভারিট থেকে সরান' : 'ফেভারিট লিস্টে যোগ করুন'}
                aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-100 hover:text-slate-900 transition-colors"
              >
                <Heart
                  className={`w-4 h-4 transition-colors ${
                    isFavorite
                      ? 'text-rose-600 fill-rose-600'
                      : 'text-slate-600 hover:text-rose-600'
                  }`}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 hover:bg-amber-100 hover:text-slate-900 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Left: Product Image Gallery & Color Variant Thumbnails */}
          <div className="space-y-3">
            <div className="w-full aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative">
              <SmartImage
                src={activeMainImageUrl}
                alt={`${product.name} - ${selectedColor || 'Main'}`}
                priority={true}
                loading="eager"
                fetchPriority="high"
                className="w-full h-full object-cover"
                containerClassName="w-full h-full"
              />
              {isOutOfStock ? (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-rose-900/90 text-white text-xs font-semibold">
                  স্টক আউট (Out of Stock)
                </span>
              ) : (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-[#064E3B]/90 text-[#FFFBEB] text-xs font-semibold">
                  স্টকে আছে ({product.stockQuantity}টি)
                </span>
              )}

              {selectedColor && (
                <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-md bg-slate-900/85 text-white text-[11px] font-bold">
                  নির্বাচিত রঙ: {selectedColor}
                </span>
              )}

              {/* Download Current Image Button */}
              <button
                type="button"
                onClick={async () => {
                  const filename = `${sanitizeFilename(product.sku || 'product')}_${sanitizeFilename(selectedColor || 'view')}.jpg`;
                  const res = await downloadSingleImage(activeMainImageUrl, filename);
                  if (res.success) {
                    onShowToast?.('success', 'ছবি ডাউনলোড শুরু হয়েছে!');
                  } else {
                    onShowToast?.('error', res.error || 'ছবি ডাউনলোড করা যায়নি।');
                  }
                }}
                title="এই ছবিটি ডাউনলোড করুন"
                className="absolute top-3 right-3 px-2 py-1 rounded-md bg-white/90 hover:bg-white text-slate-700 hover:text-emerald-900 text-[11px] font-semibold flex items-center gap-1 shadow-xs transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-700" />
                <span>ছবি নামান</span>
              </button>
            </div>

            {/* Color Variant Thumbnails Underneath the Main Image Frame */}
            {/* Color Variant Horizontal Responsive Gallery Underneath the Main Image Frame */}
            {colorVariants.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-600 font-semibold">
                  <span className="flex items-center gap-1">
                    <Palette className="w-3.5 h-3.5 text-orange-600" />
                    <span>রঙ অনুযায়ী ছবি দেখুন ও নির্বাচন করুন ({colorVariants.length}টি রঙ):</span>
                  </span>
                  <span className="text-[#064E3B] font-bold">
                    {selectedColor}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 overflow-x-auto pb-2 pt-0.5 scrollbar-thin">
                  {colorVariants.map((variant) => {
                    const isPreviewSelected = selectedColor === variant.color;
                    const colorQty = colorQuantities[variant.color] || 0;
                    return (
                      <button
                        key={variant.variantId}
                        type="button"
                        onClick={() => handleSelectColorThumbnail(variant.color)}
                        className={`group shrink-0 w-20 sm:w-24 rounded-xl overflow-hidden border-2 transition-all text-left bg-white relative p-1.5 cursor-pointer ${
                          isPreviewSelected
                            ? 'border-orange-600 ring-2 ring-orange-500/25 shadow-xs scale-[1.02]'
                            : colorQty > 0
                              ? 'border-[#064E3B] ring-1 ring-emerald-500/20'
                              : 'border-slate-200 opacity-85 hover:opacity-100 hover:border-slate-300'
                        }`}
                      >
                        <div className="aspect-square w-full rounded-lg overflow-hidden bg-slate-100 relative">
                          <SmartImage
                            src={variant.imageUrl}
                            alt={`${product.name} - ${variant.color}`}
                            className="w-full h-full object-cover transition-transform group-hover:scale-105"
                          />
                          {colorQty > 0 && (
                            <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#064E3B] text-white text-[9.5px] font-bold shadow-2xs">
                              {colorQty} পিস
                            </span>
                          )}
                          {isPreviewSelected && (
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-orange-600 text-white text-[8px] font-bold shadow-xs">
                              Active
                            </span>
                          )}
                        </div>
                        <div
                          className={`mt-1 text-[10.5px] font-bold truncate text-center ${
                            isPreviewSelected
                              ? 'text-orange-950 font-black'
                              : colorQty > 0
                                ? 'text-emerald-950'
                                : 'text-slate-700'
                          }`}
                        >
                          {variant.color}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Reseller Marketing Tools Card */}
            <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                  <span>রিসেলার মার্কেটিং কিট (Marketing Tools)</span>
                </span>
                <span className="text-[10px] text-emerald-700 font-medium">
                  {galleryImages.length}টি ছবি
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (onRequestImageDownload) {
                      onRequestImageDownload(product);
                    } else {
                      const filename = `${sanitizeFilename(product.sku || 'product')}.jpg`;
                      downloadSingleImage(activeMainImageUrl, filename).then((r) => {
                        if (r.success) onShowToast?.('success', 'ছবি ডাউনলোড শুরু হয়েছে!');
                      });
                    }
                  }}
                  className="py-1.5 px-2.5 rounded-lg bg-white border border-emerald-200 hover:border-emerald-600 text-emerald-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>ছবি ডাউনলোড ({galleryImages.length})</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const res = await copyProductTitle(product);
                    if (res.success) {
                      onShowToast?.('success', '✓ প্রোডাক্টের পূর্ণ টাইটেল কপি হয়েছে!');
                    }
                  }}
                  className="py-1.5 px-2.5 rounded-lg bg-white border border-emerald-200 hover:border-emerald-600 text-emerald-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>টাইটেল কপি</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const res = await copyProductDescription(product);
                    if (res.success) {
                      onShowToast?.('success', '✓ প্রোডাক্টের সম্পূর্ণ বিবরণ কপি হয়েছে!');
                    }
                  }}
                  className="py-1.5 px-2.5 rounded-lg bg-white border border-emerald-200 hover:border-emerald-600 text-emerald-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>বিবরণ কপি</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const res = await copyFullMarketingPost(product, storeSettings);
                    if (res.success) {
                      onShowToast?.('success', '✓ সম্পূর্ণ পোস্ট (টাইটেল + দাম + বিবরণ) কপি হয়েছে!');
                    }
                  }}
                  className="py-1.5 px-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <Share2 className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                  <span>FB/WA পোস্ট কপি</span>
                </button>
              </div>
            </div>

            {/* Single Product Description */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2 text-xs text-slate-700 leading-relaxed whitespace-pre-line">
              <p className="font-semibold text-slate-900">পণ্যের বিবরণ (Description):</p>
              <p>{product.description || product.bengaliDescription || product.englishDescription || product.shortDescription}</p>
              {product.englishDescription && product.bengaliDescription && product.bengaliDescription !== product.englishDescription && !product.description && (
                <p className="text-slate-500 pt-1 border-t border-slate-200/70">
                  {product.englishDescription}
                </p>
              )}
            </div>
          </div>

          {/* Right: Pricing, Multi-Color Independent Quantity Selection & Specifications */}
          <div className="space-y-4">
            <div>
              <h2
                id="modal-product-title"
                className="font-display text-lg sm:text-xl font-bold text-slate-900 leading-snug"
              >
                {product.name}
              </h2>
              {product.bengaliSubtitle && (
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  {product.bengaliSubtitle}
                </p>
              )}
            </div>

            {/* Reseller & Customer Pricing Card */}
            <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-amber-300/80 space-y-2">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-700">
                  মূল্য:
                </span>
                <span className="font-mono-price text-xl font-bold text-slate-900">
                  {formatBdtPrice(product.resellerBasePriceBdt)}
                </span>
              </div>
              <div className="flex items-baseline justify-between text-xs pt-1.5 border-t border-amber-200/80">
                <span className="text-slate-600">প্রস্তাবিত কাস্টমার বিক্রয়মূল্য:</span>
                <span className="font-mono-price font-semibold text-[#064E3B]">
                  {formatBdtPrice(product.suggestedCustomerPriceBdt)} (সম্ভাব্য মার্জিন{' '}
                  {formatBdtPrice(unitSuggestedMargin)}/পিস)
                </span>
              </div>
            </div>

            {/* Size Selection - only shown when sizes are configured */}
            {product.availableSizes &&
              product.availableSizes.filter(Boolean).length > 0 &&
              !(
                product.availableSizes.length === 1 &&
                (product.availableSizes[0].toLowerCase() === 'default' ||
                  product.availableSizes[0].toLowerCase() === 'standard' ||
                  product.availableSizes[0].toLowerCase() === 'n/a')
              ) && (
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    সাইজ নির্বাচন করুন (Size):{' '}
                    <span className="text-emerald-800 font-bold">{selectedSize || 'নির্বাচিত নয়'}</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {product.availableSizes.filter(Boolean).map((size) => {
                      const active = selectedSize === size;
                      return (
                        <button
                          key={size}
                          type="button"
                          onClick={() => setSelectedSize(size)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            active
                              ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {size}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Multi-Color Independent Quantity Controls */}
            {!isOutOfStock && (
              <div className="space-y-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-800">
                    রঙ ও প্রতিটি রঙের পরিমাণ নির্বাচন করুন:
                  </label>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[#064E3B] text-[11px] font-bold">
                    মোট: {totalSelectedQuantity} পিস
                  </span>
                </div>

                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {colorVariants.map((variant) => {
                    const qty = colorQuantities[variant.color] || 0;
                    const isPreviewed = selectedColor === variant.color;
                    return (
                      <div
                        key={variant.variantId}
                        onClick={() => handleSelectColorThumbnail(variant.color)}
                        className={`flex items-center justify-between gap-2.5 p-2 rounded-xl border transition-all cursor-pointer ${
                          qty > 0
                            ? 'bg-emerald-50/70 border-[#064E3B] shadow-2xs'
                            : isPreviewed
                              ? 'bg-white border-orange-400'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                            <SmartImage
                              src={variant.imageUrl}
                              alt={variant.color}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                              <span>{variant.color}</span>
                              {qty > 0 && (
                                <span className="text-[10px] font-bold text-[#064E3B] bg-emerald-100 px-1.5 py-0.5 rounded">
                                  নির্বাচিত
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {qty > 0 ? `${qty} পিস অর্ডারে যুক্ত হবে` : 'পরিমাণ ০ (অর্ডারে যুক্ত নয়)'}
                            </div>
                          </div>
                        </div>

                        <div
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleAdjustColorQuantity(variant.color, -1)}
                            disabled={qty <= 0}
                            aria-label={`Decrease quantity for ${variant.color}`}
                            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center font-mono-price text-xs font-bold text-slate-900">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAdjustColorQuantity(variant.color, 1)}
                            disabled={qty >= maxQty}
                            aria-label={`Increase quantity for ${variant.color}`}
                            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-35"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Selected Colors Summary Strip */}
                {selectedColorEntries.length > 0 ? (
                  <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 flex flex-wrap items-center gap-1.5">
                    <span className="font-bold">নির্বাচিত রঙ ও পরিমাণ:</span>
                    {selectedColorEntries.map((v) => (
                      <span
                        key={v.color}
                        className="px-2 py-0.5 rounded-md bg-white border border-emerald-300 font-semibold inline-flex items-center gap-1"
                      >
                        <span>
                          {v.color}: <b>{colorQuantities[v.color]} পিস</b>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setHasCustomizedMultiColor(true);
                            setColorQuantities((prev) => ({
                              ...prev,
                              [v.color]: 0,
                            }));
                          }}
                          className="text-slate-400 hover:text-rose-600 transition-colors"
                          title={`${v.color} সরান`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    <span className="ml-auto font-bold text-[#064E3B]">
                      সর্বমোট: {totalSelectedQuantity} পিস
                    </span>
                  </div>
                ) : (
                  <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold">
                    অর্ডার করার জন্য অন্তত একটি রঙের পরিমাণ ১ পিস বা তার বেশি নির্বাচন করুন।
                  </div>
                )}

                {/* Reseller Selling Price Input */}
                <div className="pt-1">
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    রিসেলার বিক্রয়মূল্য (প্রতি পিস ৳):
                  </label>
                  <input
                    type="number"
                    min={product.resellerBasePriceBdt}
                    value={resellerSellingPrice}
                    onChange={(e) => setResellerSellingPrice(e.target.value)}
                    placeholder={`${product.suggestedCustomerPriceBdt}`}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono-price text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                {(() => {
                  const parsedSell = Math.max(
                    0,
                    Number(resellerSellingPrice) || product.suggestedCustomerPriceBdt
                  );
                  const isValidPrice = parsedSell >= product.resellerBasePriceBdt;
                  const effectiveQty = Math.max(1, totalSelectedQuantity);
                  const unitProfit = Math.max(0, parsedSell - product.resellerBasePriceBdt);
                  const itemSubtotal = parsedSell * effectiveQty;
                  const totalProfit = unitProfit * effectiveQty;

                  return (
                    <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                      {!isValidPrice ? (
                        <span className="text-rose-600 font-semibold">
                          বিক্রয়মূল্য অবশ্যই মূল্যের ({formatBdtPrice(product.resellerBasePriceBdt)}) সমান বা বেশি হতে হবে।
                        </span>
                      ) : (
                        <>
                          <span className="text-slate-600">
                            মোট মূল্য ({effectiveQty} পিস):{' '}
                            <strong className="font-mono-price text-slate-900">
                              {formatBdtPrice(itemSubtotal)}
                            </strong>
                          </span>
                          <span className="text-emerald-800 font-semibold">
                            আপনার সম্ভাব্য লাভ:{' '}
                            <strong className="font-mono-price">
                              {formatBdtPrice(totalProfit)}
                            </strong>
                          </span>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* Two Side-by-Side Selection Action Buttons */}
                <div className="pt-2 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isOutOfStock) {
                        const parsedSell = Math.max(
                          product.resellerBasePriceBdt,
                          Number(resellerSellingPrice) || product.suggestedCustomerPriceBdt
                        );
                        const finalSize =
                          selectedSize || product.availableSizes?.[0] || 'Standard';
                        const effectiveMap = buildEffectiveColorQuantities();

                        syncProductColorQuantitiesToCart({
                          product,
                          selectedSize: finalSize,
                          sellingPricePerUnitBdt: parsedSell,
                          colorQuantities: effectiveMap,
                          catalogProducts,
                        });
                        onShowToast?.(
                          'success',
                          `"${product.name}" কার্টে সংরক্ষিত হয়েছে! আরও প্রোডাক্ট নির্বাচন করুন।`
                        );
                      }
                      onClose();
                      onNavigate?.('/');
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-[#064E3B] bg-white hover:bg-emerald-50 text-[#064E3B] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>আরও প্রোডাক্ট যোগ করুন</span>
                  </button>

                  <button
                    type="button"
                    disabled={isOutOfStock}
                    onClick={() => {
                      if (isOutOfStock) return;
                      const parsedSell =
                        Number(resellerSellingPrice) || product.suggestedCustomerPriceBdt;
                      if (parsedSell < product.resellerBasePriceBdt) {
                        onShowToast?.(
                          'error',
                          `বিক্রয়মূল্য কমপক্ষে ৳${product.resellerBasePriceBdt} হতে হবে।`
                        );
                        return;
                      }
                      const finalSize =
                        selectedSize || product.availableSizes?.[0] || 'Standard';
                      const effectiveMap = buildEffectiveColorQuantities();
                      const syncedItems = syncProductColorQuantitiesToCart({
                        product,
                        selectedSize: finalSize,
                        sellingPricePerUnitBdt: parsedSell,
                        colorQuantities: effectiveMap,
                        catalogProducts,
                      });

                      const primaryColor =
                        selectedColorEntries[0]?.color ||
                        selectedColor ||
                        colorVariants[0]?.color ||
                        'Default';
                      const primaryQty =
                        Object.values(effectiveMap).reduce(
                          (acc, q) => acc + Math.max(0, q || 0),
                          0
                        ) || 1;
                      const parentId =
                        product.parentProductId ||
                        product.productGroupId ||
                        product.id;

                      onClose();
                      onProceedToOrder({
                        product,
                        selectedColor: primaryColor,
                        selectedSize: finalSize,
                        quantity: primaryQty,
                        selectedVariantImage: resolveProductColorVariantImage(
                          product,
                          primaryColor,
                          catalogProducts
                        ),
                        colorQuantities: effectiveMap,
                        variantItems: syncedItems.filter(
                          (it) =>
                            it.productId === product.id ||
                            it.parentProductId === parentId
                        ),
                      });
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                    <span>পরবর্তী ধাপে যান</span>
                  </button>
                </div>
              </div>
            )}

            {/* Specifications */}
            <div>
              <h3 className="text-xs font-semibold text-slate-900 mb-2">
                স্পেসিফিকেশন (Specifications)
              </h3>
              <ul className="space-y-1.5">
                {product.specifications.map((spec, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-slate-600">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <span>{spec}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
              <Truck className="w-4 h-4 text-orange-600 shrink-0" />
              <span>{product.deliveryEstimate}</span>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500 text-center sm:text-left">
            একই প্রোডাক্টের একাধিক রঙ ও পরিমাণ অথবা একাধিক প্রোডাক্ট একসাথে অর্ডার লিস্টে যুক্ত করে একবারে অর্ডার সম্পন্ন করতে পারবেন।
          </p>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={() => {
                if (!isOutOfStock) {
                  const parsedSell = Math.max(
                    product.resellerBasePriceBdt,
                    Number(resellerSellingPrice) || product.suggestedCustomerPriceBdt
                  );
                  const finalSize =
                    selectedSize || product.availableSizes?.[0] || 'Standard';
                  const effectiveMap = buildEffectiveColorQuantities();

                  syncProductColorQuantitiesToCart({
                    product,
                    selectedSize: finalSize,
                    sellingPricePerUnitBdt: parsedSell,
                    colorQuantities: effectiveMap,
                    catalogProducts,
                  });
                  onShowToast?.(
                    'success',
                    `"${product.name}" কার্টে সংরক্ষিত হয়েছে! আরও প্রোডাক্ট নির্বাচন করুন।`
                  );
                }
                onClose();
                onNavigate?.('/');
              }}
              className="flex-1 sm:flex-initial px-3.5 py-2 rounded-lg border border-[#064E3B] bg-white hover:bg-emerald-50 text-xs font-bold text-[#064E3B] transition-colors"
            >
              আরও প্রোডাক্ট যোগ করুন
            </button>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                if (isOutOfStock) return;
                const parsedSell =
                  Number(resellerSellingPrice) || product.suggestedCustomerPriceBdt;
                if (parsedSell < product.resellerBasePriceBdt) {
                  onShowToast?.(
                    'error',
                    `বিক্রয়মূল্য কমপক্ষে ৳${product.resellerBasePriceBdt} হতে হবে।`
                  );
                  return;
                }
                const finalSize =
                  selectedSize || product.availableSizes?.[0] || 'Standard';
                const effectiveMap = buildEffectiveColorQuantities();
                const syncedItems = syncProductColorQuantitiesToCart({
                  product,
                  selectedSize: finalSize,
                  sellingPricePerUnitBdt: parsedSell,
                  colorQuantities: effectiveMap,
                  catalogProducts,
                });

                const primaryColor =
                  selectedColorEntries[0]?.color ||
                  selectedColor ||
                  colorVariants[0]?.color ||
                  'Default';
                const primaryQty =
                  Object.values(effectiveMap).reduce(
                    (acc, q) => acc + Math.max(0, q || 0),
                    0
                  ) || 1;
                const parentId =
                  product.parentProductId ||
                  product.productGroupId ||
                  product.id;

                onClose();
                onProceedToOrder({
                  product,
                  selectedColor: primaryColor,
                  selectedSize: finalSize,
                  quantity: primaryQty,
                  selectedVariantImage: resolveProductColorVariantImage(
                    product,
                    primaryColor,
                    catalogProducts
                  ),
                  colorQuantities: effectiveMap,
                  variantItems: syncedItems.filter(
                    (it) =>
                      it.productId === product.id ||
                      it.parentProductId === parentId
                  ),
                });
              }}
              className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                isOutOfStock
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-orange-600 hover:bg-orange-700 text-white'
              }`}
            >
              {isOutOfStock ? (
                <>
                  <Ban className="w-3.5 h-3.5" />
                  <span>স্টক আউট</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>পরবর্তী ধাপে যান</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface OrderPlacementModalProps {
  orderIntent: PendingOrderIntent | null;
  authSession: AuthSessionState;
  userProfile: UserDeliveryProfile | null;
  storeSettings: StoreSettingsConfig;
  products?: ProductItem[];
  orders?: OrderRecord[];
  onClose: () => void;
  onRequireLogin: (intent: PendingOrderIntent) => void;
  onOrderCreated: (order: OrderRecord) => void;
  onNavigate: (path: KnownRoutePath) => void;
  onVerificationRefreshed?: (verified: boolean, profile: UserDeliveryProfile | null) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const OrderPlacementModal: React.FC<OrderPlacementModalProps> = (props) => {
  return <ResellerOrderingFlow {...props} />;
};

const _unused_LegacyModal: React.FC<OrderPlacementModalProps> = ({
  orderIntent,
  authSession,
  userProfile,
  storeSettings,
  onClose,
  onRequireLogin,
  onOrderCreated,
  onNavigate,
  onVerificationRefreshed,
}) => {
  const product = orderIntent?.product || null;

  const [selectedColor, setSelectedColor] = useState('Default');
  const [selectedSize, setSelectedSize] = useState('Standard');
  const [quantity, setQuantity] = useState(1);
  const [sellingPricePerUnitBdt, setSellingPricePerUnitBdt] = useState(0);

  const [customerFullName, setCustomerFullName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [district, setDistrict] = useState('Dhaka');
  const [area, setArea] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryZone, setDeliveryZone] = useState<DeliveryZoneType>('inside_dhaka');
  const [orderNotes, setOrderNotes] = useState('');
  const [saveProfileDefault, setSaveProfileDefault] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<OrderRecord | null>(null);

  useEffect(() => {
    if (orderIntent && orderIntent.product) {
      const p = orderIntent.product;
      const validColors = (p.availableColors || []).filter(Boolean);
      const hasRealColors =
        validColors.length > 0 &&
        !(
          validColors.length === 1 &&
          (validColors[0].toLowerCase() === 'default' ||
            validColors[0].toLowerCase() === 'standard' ||
            validColors[0].toLowerCase() === 'n/a')
        );

      const validSizes = (p.availableSizes || []).filter(Boolean);
      const hasRealSizes =
        validSizes.length > 0 &&
        !(
          validSizes.length === 1 &&
          (validSizes[0].toLowerCase() === 'default' ||
            validSizes[0].toLowerCase() === 'standard' ||
            validSizes[0].toLowerCase() === 'n/a')
        );

      setSelectedColor(
        orderIntent.selectedColor || (hasRealColors ? validColors[0] : 'N/A')
      );
      setSelectedSize(
        orderIntent.selectedSize || (hasRealSizes ? validSizes[0] : 'N/A')
      );
      setQuantity(Math.max(1, Math.min(p.stockQuantity || 1, orderIntent.quantity || 1)));
      setSellingPricePerUnitBdt(p.suggestedCustomerPriceBdt || p.resellerBasePriceBdt);
      setFormError(null);
      setCreatedOrder(null);
    }
  }, [orderIntent]);

  // Prefill from saved user profile or auth session
  useEffect(() => {
    if (userProfile) {
      if (userProfile.displayName) setCustomerFullName(userProfile.displayName);
      if (userProfile.phone) setCustomerMobile(userProfile.phone);
      if (userProfile.defaultDistrict) {
        setDistrict(userProfile.defaultDistrict);
        setDeliveryZone(
          userProfile.defaultDistrict === 'Dhaka' ? 'inside_dhaka' : 'outside_dhaka'
        );
      }
      if (userProfile.defaultArea) setArea(userProfile.defaultArea);
      if (userProfile.defaultAddress) setDeliveryAddress(userProfile.defaultAddress);
    } else if (authSession.displayName && !customerFullName) {
      setCustomerFullName(authSession.displayName);
    }
  }, [userProfile, authSession.displayName]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    if (orderIntent) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [orderIntent, isSubmitting, onClose]);

  const liveBreakdown = useMemo(() => {
    if (!product) return null;
    const validSelling = Math.max(
      product.resellerBasePriceBdt,
      Number.isFinite(sellingPricePerUnitBdt)
        ? sellingPricePerUnitBdt
        : product.resellerBasePriceBdt
    );
    return calculateOrderPricingBreakdown({
      basePricePerUnitBdt: product.resellerBasePriceBdt,
      sellingPricePerUnitBdt: validSelling,
      quantity,
      deliveryZone,
      storeSettings,
    });
  }, [product, sellingPricePerUnitBdt, quantity, deliveryZone, storeSettings]);

  if (!orderIntent || !product) return null;

  const isOutOfStock =
    product.stockStatus === 'out_of_stock' || product.stockQuantity <= 0;
  const isAuthenticatedUser =
    authSession.isAuthenticated && !authSession.isTemporaryDemoState && !!authSession.uid;

  const handleDistrictChange = (newDistrict: string) => {
    setDistrict(newDistrict);
    if (newDistrict === 'Dhaka') {
      setDeliveryZone('inside_dhaka');
    } else {
      setDeliveryZone('outside_dhaka');
    }
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    if (!isAuthenticatedUser || !authSession.uid) {
      onRequireLogin({
        product,
        selectedColor,
        selectedSize,
        quantity,
      });
      return;
    }

    if (isOutOfStock) {
      setFormError('দুঃখিত, এই পণ্যটি বর্তমানে স্টক আউট রয়েছে।');
      return;
    }

    if (quantity < 1 || quantity > product.stockQuantity) {
      setFormError(
        `অবৈধ পরিমাণ। সর্বোচ্চ ${product.stockQuantity}টি অর্ডার করা যাবে।`
      );
      return;
    }

    if (customerFullName.trim().length < 2) {
      setFormError('অনুগ্রহ করে গ্রাহকের পূর্ণ নাম লিখুন।');
      return;
    }

    if (!BD_MOBILE_REGEX.test(customerMobile.trim())) {
      setFormError(
        'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 01712345678 অথবা +8801712345678)।'
      );
      return;
    }

    if (area.trim().length < 2) {
      setFormError('অনুগ্রহ করে থানা / এরিয়া উল্লেখ করুন।');
      return;
    }

    if (deliveryAddress.trim().length < 5) {
      setFormError('অনুগ্রহ করে সম্পূর্ণ ডেলিভারি ঠিকানা (বাসা/রোড/এলাকা) লিখুন।');
      return;
    }

    if (
      !Number.isFinite(sellingPricePerUnitBdt) ||
      sellingPricePerUnitBdt < product.resellerBasePriceBdt
    ) {
      setFormError(
        `কাস্টমার বিক্রয়মূল্য রিসেলার বেস প্রাইসের (${formatBdtPrice(
          product.resellerBasePriceBdt
        )}) কম হতে পারবে না।`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const savedOrder = await createOrderWithHistory({
        product,
        selectedColor,
        selectedSize,
        customerFullName,
        customerMobile,
        deliveryAddress,
        district,
        area,
        deliveryZone,
        quantity,
        sellingPricePerUnitBdt,
        orderNotes,
        storeSettings,
      });

      if (saveProfileDefault && authSession.uid) {
        try {
          await saveUserDeliveryProfile(authSession.uid, {
            displayName: customerFullName,
            email: authSession.phoneOrEmail || '',
            phone: customerMobile,
            defaultDistrict: district,
            defaultArea: area,
            defaultAddress: deliveryAddress,
            existingCreatedAt: userProfile?.createdAt,
          });
        } catch {
          // Non-blocking profile prefill save
        }
      }

      setCreatedOrder(savedOrder);
      onOrderCreated(savedOrder);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'অর্ডার সাবমিট করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-order-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/65 backdrop-blur-xs"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <PackageCheck className="w-5 h-5 text-amber-300 shrink-0" />
            <div>
              <h2 id="modal-order-title" className="font-display text-base font-bold">
                ক্যাশ অন ডেলিভারি ও রিসেলার অর্ডার সাবমিশন
              </h2>
              <p className="text-[11px] text-emerald-100/85">
                Cloud Firestore Live Order Placement · Phase 3
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close order modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-200 hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Selected Product Summary */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="w-16 h-14 rounded-lg overflow-hidden shrink-0 border border-slate-200">
              <SmartImage
                src={product.mainImage || product.imageUrl}
                alt={product.name}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <span className="font-mono-price font-semibold text-emerald-900">
                  {product.sku}
                </span>
                <span>·</span>
                <span>{product.category}</span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {product.name}
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                রিসেলার বেস প্রাইস:{' '}
                <span className="font-mono-price font-bold text-slate-900">
                  {formatBdtPrice(product.resellerBasePriceBdt)}
                </span>{' '}
                · প্রস্তাবিত খুচরা মূল্য:{' '}
                <span className="font-mono-price font-semibold text-emerald-800">
                  {formatBdtPrice(product.suggestedCustomerPriceBdt)}
                </span>
              </p>
            </div>
          </div>

          {/* 1. Order Created Confirmation View */}
          {createdOrder ? (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-300 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-[#064E3B] mx-auto" />
                <h3 className="font-display text-lg font-bold text-slate-900">
                  অর্ডার সফলভাবে গ্রহণ করা হয়েছে!
                </h3>
                <p className="text-xs text-slate-600">
                  আপনার অর্ডার আইডি:{' '}
                  <span className="font-mono-price font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-emerald-200">
                    {createdOrder.orderId}
                  </span>
                </p>
                <p className="text-xs text-emerald-900 font-medium">
                  বর্তমান স্ট্যাটাস: পেন্ডিং (Pending)
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">গ্রাহকের নাম ও মোবাইল:</span>
                  <span className="font-semibold text-slate-900">
                    {createdOrder.customerFullName} ({createdOrder.customerMobile})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">ডেলিভারি ঠিকানা:</span>
                  <span className="font-medium text-slate-800 text-right">
                    {createdOrder.deliveryAddress}, {createdOrder.area},{' '}
                    {createdOrder.district}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">পণ্যের সাবটোটাল ({createdOrder.quantity}টি):</span>
                  <span className="font-mono-price font-semibold text-slate-900">
                    {formatBdtPrice(createdOrder.quantitySubtotalBdt)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">ডেলিভারি চার্জ:</span>
                  <span className="font-mono-price font-semibold text-slate-900">
                    {formatBdtPrice(createdOrder.deliveryChargeBdt)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                  <span>কাস্টমার প্রদেয় মোট (COD Total):</span>
                  <span className="font-mono-price text-[#064E3B]">
                    {formatBdtPrice(createdOrder.customerPayableTotalBdt)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-900 pt-1">
                  <span>সম্ভাব্য রিসেলার মার্জিন (Potential Margin):</span>
                  <span className="font-mono-price font-bold">
                    {formatBdtPrice(createdOrder.potentialGrossMarginBdt)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('/order-history');
                  }}
                  className="px-4 py-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
                >
                  অর্ডার লিস্টে দেখুন (Order History)
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors"
                >
                  কেনাকাটা চালিয়ে যান
                </button>
              </div>
            </div>
          ) : !isAuthenticatedUser ? (
            /* 2. Unauthenticated User Gate */
            <div className="p-5 rounded-2xl bg-[#FFFBEB] border border-amber-300 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-orange-600 text-white flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    অর্ডার প্লেস করতে লগইন প্রয়োজন (Authentication Required)
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    আপনার অর্ডার ট্র্যাকিং, রিসেলার মার্জিন হিসাব এবং ডেলিভারি স্ট্যাটাস নিরাপদে সংরক্ষণের জন্য লগইন করা আবশ্যক। লগইন করার সাথে সাথেই আপনি পুনরায় এই অর্ডার ফর্মে ফিরে আসবেন।
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRequireLogin({
                      product,
                      selectedColor,
                      selectedSize,
                      quantity,
                    })
                  }
                  className="px-4 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition-colors"
                >
                  লগইন পেজে যান ও অর্ডার সম্পন্ন করুন
                </button>
              </div>
            </div>
          ) : (
            /* 3. Authenticated Order Placement Form */
            <form onSubmit={handleOrderSubmit} className="space-y-4">
              {!authSession.emailVerified && (
                <EmailVerificationBanner
                  email={authSession.email || authSession.phoneOrEmail}
                  emailVerified={authSession.emailVerified}
                  onVerificationRefreshed={
                    onVerificationRefreshed || (() => {})
                  }
                />
              )}

              {formError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-xs text-rose-900">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Variant & Quantity Row */}
              {(() => {
                const validColors = (product.availableColors || []).filter(Boolean);
                const hasRealColors =
                  validColors.length > 0 &&
                  !(
                    validColors.length === 1 &&
                    (validColors[0].toLowerCase() === 'default' ||
                      validColors[0].toLowerCase() === 'standard' ||
                      validColors[0].toLowerCase() === 'n/a')
                  );

                const validSizes = (product.availableSizes || []).filter(Boolean);
                const hasRealSizes =
                  validSizes.length > 0 &&
                  !(
                    validSizes.length === 1 &&
                    (validSizes[0].toLowerCase() === 'default' ||
                      validSizes[0].toLowerCase() === 'standard' ||
                      validSizes[0].toLowerCase() === 'n/a')
                  );

                const colCount = (hasRealColors ? 1 : 0) + (hasRealSizes ? 1 : 0) + 1;
                const gridClass =
                  colCount === 3
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : colCount === 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1';

                return (
                  <div className={`grid ${gridClass} gap-3`}>
                    {hasRealColors && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          রঙ (Color)
                        </label>
                        <select
                          value={selectedColor}
                          onChange={(e) => setSelectedColor(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900"
                        >
                          {validColors.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {hasRealSizes && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          সাইজ (Size)
                        </label>
                        <select
                          value={selectedSize}
                          onChange={(e) => setSelectedSize(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900"
                        >
                          {validSizes.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    পরিমাণ (সর্বোচ্চ {product.stockQuantity}টি)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={Math.min(50, product.stockQuantity)}
                    value={quantity}
                    onChange={(e) =>
                      setQuantity(
                        Math.max(
                          1,
                          Math.min(
                            Math.min(50, product.stockQuantity),
                            parseInt(e.target.value, 10) || 1
                          )
                        )
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono-price text-xs font-bold text-slate-900"
                  />
                </div>
              </div>
            );
          })()}

              {/* Reseller Selling Price Input */}
              <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-amber-300/90 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="selling-price-input"
                      className="block text-xs font-bold text-slate-900"
                    >
                      প্রতি পিস কাস্টমার বিক্রয়মূল্য (৳) — Reseller Selling Price
                    </label>
                    <p className="text-[11px] text-slate-600">
                      রিসেলার বেস প্রাইস{' '}
                      <strong className="font-mono-price">
                        {formatBdtPrice(product.resellerBasePriceBdt)}
                      </strong>{' '}
                      এর সমান বা বেশি হতে হবে (প্রস্তাবিত:{' '}
                      {formatBdtPrice(product.suggestedCustomerPriceBdt)})
                    </p>
                  </div>
                  <div className="w-full sm:w-40">
                    <input
                      id="selling-price-input"
                      type="number"
                      min={product.resellerBasePriceBdt}
                      max={500000}
                      value={sellingPricePerUnitBdt}
                      onChange={(e) =>
                        setSellingPricePerUnitBdt(parseInt(e.target.value, 10) || 0)
                      }
                      className="w-full px-3 py-2 rounded-lg border border-amber-400 bg-white font-mono-price text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-800"
                    />
                  </div>
                </div>
              </div>

              {/* Customer Delivery Information */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    গ্রাহকের পূর্ণ নাম (Customer Full Name) *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerFullName}
                    onChange={(e) => setCustomerFullName(e.target.value)}
                    placeholder="গ্রাহকের নাম লিখুন"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বাংলাদেশি মোবাইল নম্বর (Customer Mobile) *
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono-price text-xs sm:text-sm"
                  />
                </div>
              </div>

              {/* District, Area & Delivery Zone */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    জেলা (District) *
                  </label>
                  <select
                    value={district}
                    onChange={(e) => handleDistrictChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900"
                  >
                    {BANGLADESH_DISTRICTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    থানা / এরিয়া (Area / Thana) *
                  </label>
                  <input
                    type="text"
                    required
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="যেমন: মিরপুর-১০ / উত্তরা"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ডেলিভারি জোন (Delivery Zone) *
                  </label>
                  <select
                    value={deliveryZone}
                    onChange={(e) =>
                      setDeliveryZone(e.target.value as DeliveryZoneType)
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                  >
                    <option value="inside_dhaka">
                      ঢাকার ভেতরে ({formatBdtPrice(storeSettings.insideDhakaDeliveryFeeBdt)})
                    </option>
                    <option value="outside_dhaka">
                      ঢাকার বাইরে ({formatBdtPrice(storeSettings.outsideDhakaDeliveryFeeBdt)})
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  সম্পূর্ণ ডেলিভারি ঠিকানা (Full Delivery Address) *
                </label>
                <textarea
                  rows={2}
                  required
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="বাসা/হোল্ডিং নম্বর, রোড, গ্রাম/মহল্লা ও ল্যান্ডমার্ক বিস্তারিত লিখুন"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    পেমেন্ট পদ্ধতি (Payment Method)
                  </label>
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#064E3B]">
                    ক্যাশ অন ডেলিভারি (Cash on Delivery — COD)
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    অর্ডার নোট (Optional Order Notes)
                  </label>
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="কুরিয়ার বা প্যাকেজিং নির্দেশনা (ঐচ্ছিক)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              </div>

              {/* Live Pricing & Reseller Margin Breakdown */}
              {liveBreakdown && (
                <div className="p-4 rounded-xl bg-slate-900 text-white space-y-2 text-xs">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      পণ্যের সাবটোটাল ({formatBdtPrice(liveBreakdown.sellingPricePerUnitBdt)} ×{' '}
                      {liveBreakdown.quantity}টি):
                    </span>
                    <span className="font-mono-price font-semibold text-white">
                      {formatBdtPrice(liveBreakdown.quantitySubtotalBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      রিসেলার বেস কস্ট ({formatBdtPrice(liveBreakdown.basePricePerUnitBdt)} ×{' '}
                      {liveBreakdown.quantity}টি):
                    </span>
                    <span className="font-mono-price">
                      {formatBdtPrice(liveBreakdown.productBaseCostBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-amber-300 font-semibold">
                    <span>সম্ভাব্য গ্রস রিসেলার মার্জিন (Potential Gross Margin):</span>
                    <span className="font-mono-price">
                      {formatBdtPrice(liveBreakdown.potentialGrossMarginBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-300 pt-1 border-t border-slate-700">
                    <span>
                      ডেলিভারি চার্জ (
                      {deliveryZone === 'inside_dhaka' ? 'ঢাকার ভেতরে' : 'ঢাকার বাইরে'} — ১ বারই প্রযোজ্য):
                    </span>
                    <span className="font-mono-price font-semibold text-white">
                      {formatBdtPrice(liveBreakdown.deliveryChargeBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-bold text-emerald-300 pt-1.5 border-t border-slate-700">
                    <span>গ্রাহক প্রদেয় সর্বমোট (Customer Payable Total):</span>
                    <span className="font-mono-price text-base">
                      {formatBdtPrice(liveBreakdown.customerPayableTotalBdt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 pt-1 flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      *সম্ভাব্য রিসেলার মার্জিন ({formatBdtPrice(liveBreakdown.potentialGrossMarginBdt)}) শুধুমাত্র প্রাক্কলিত হিসাব — অর্ডার প্লেস করার সাথে সাথে ওয়ালেটে জমা বা নিশ্চিত আয় হিসেবে গণ্য হয় না।
                    </span>
                  </p>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveProfileDefault}
                  onChange={(e) => setSaveProfileDefault(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-800"
                />
                <span>পরবর্তী অর্ডারের জন্য এই ডেলিভারি তথ্য প্রোফাইলে সংরক্ষণ করুন</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  বাতিল (Cancel)
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isOutOfStock}
                  className="px-5 py-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] disabled:bg-slate-400 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>সাবমিট হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <ShoppingBag className="w-4 h-4" />
                      <span>অর্ডার কনফার্ম করুন (Place COD Order)</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};


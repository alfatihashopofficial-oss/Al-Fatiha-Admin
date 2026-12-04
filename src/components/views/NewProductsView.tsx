import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  ShoppingBag,
  Info,
  Copy,
  Check,
  Heart,
  Star,
  ChevronLeft,
  ChevronRight,
  Share2,
  Calendar,
  Layers,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface NewProductsViewProps {
  products: ProductItem[];
  isLoading: boolean;
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function NewProductsView({
  products,
  isLoading,
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
  onShowToast,
}: NewProductsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeImageIndices, setActiveImageIndices] = useState<Record<string, number>>({});
  const [displayCount, setDisplayCount] = useState<number>(10);

  // Filter only published products and sort by newest first (createdAt / updatedAt)
  const sortedNewProducts = useMemo(() => {
    return [...products]
      .filter((p) => p.publicationStatus === 'published')
      .sort((a, b) => {
        const timeA = new Date(a.createdAt || 0).getTime();
        const timeB = new Date(b.createdAt || 0).getTime();
        return timeB - timeA;
      });
  }, [products]);

  const visibleProducts = useMemo(() => {
    return sortedNewProducts.slice(0, displayCount);
  }, [sortedNewProducts, displayCount]);

  const handleCopyCaption = (product: ProductItem) => {
    const text = `🛍️ পণ্য: ${product.name}\n🔖 কোড (SKU): ${product.sku}\n💰 বিক্রয় মূল্য: ৳${product.suggestedCustomerPriceBdt}\n📦 ক্যাটাগরি: ${product.category}\n\n📝 বিবরণ:\n${product.description || product.bengaliDescription}\n\n👉 অর্ডার করতে ইনবক্স করুন বা দ্রুত ডেলিভারির জন্য যোগাযোগ করুন।`;
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedId(product.id);
        onShowToast('success', 'প্রোডাক্ট বিবরণ ও ক্যাপশন কপি হয়েছে!');
        setTimeout(() => setCopiedId(null), 2500);
      },
      () => {
        onShowToast('error', 'ক্লিপবোর্ডে কপি করা সম্ভব হয়নি।');
      }
    );
  };

  const handleNextImage = (productId: string, totalImages: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveImageIndices((prev) => ({
      ...prev,
      [productId]: ((prev[productId] || 0) + 1) % totalImages,
    }));
  };

  const handlePrevImage = (productId: string, totalImages: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveImageIndices((prev) => ({
      ...prev,
      [productId]: ((prev[productId] || 0) - 1 + totalImages) % totalImages,
    }));
  };

  return (
    <div className="w-full max-w-3xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Header */}
      <div className="mb-6 bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-600 rounded-2xl p-5 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              নতুন প্রোডাক্ট ফিড (New Arrivals)
            </h1>
            <p className="text-xs sm:text-sm text-blue-100 mt-0.5">
              অ্যাডমিন কর্তৃক সাম্প্রতিক প্রকাশিত অরিজিনাল পণ্যগুলোর ফেসবুক-স্টাইল লাইভ পোস্ট ফিড
            </p>
          </div>
        </div>
      </div>

      {/* Loading State */}
      {isLoading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 animate-pulse space-y-3"
            >
              <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
              <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl w-full" />
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && visibleProducts.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
          <Sparkles className="w-12 h-12 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
            কোন নতুন প্রোডাক্ট পাওয়া যায়নি
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            অ্যাডমিন নতুন পণ্য প্রকাশ করলে তা স্বয়ংক্রিয়ভাবে এখানে যুক্ত হবে।
          </p>
        </div>
      )}

      {/* Facebook-style Vertical Feed */}
      <div className="space-y-6">
        {visibleProducts.map((product) => {
          const allImages = [
            product.mainImage,
            ...(Array.isArray(product.additionalImages) ? product.additionalImages : []),
          ].filter(Boolean);
          const currentImgIndex = activeImageIndices[product.id] || 0;
          const currentImage = allImages[currentImgIndex] || product.mainImage;
          const profitMargin = Math.max(
            0,
            product.suggestedCustomerPriceBdt - product.resellerBasePriceBdt
          );

          return (
            <article
              key={product.id}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden transition-all hover:border-blue-300 dark:hover:border-blue-800"
            >
              {/* Post Header */}
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                    AF
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>Al Fatiha Admin</span>
                      <span className="text-[10px] bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 px-1.5 py-0.2 rounded font-medium">
                        অফিসিয়াল পোস্ট
                      </span>
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {product.createdAt
                          ? new Date(product.createdAt).toLocaleDateString('bn-BD', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })
                          : 'সম্প্রতি প্রকাশিত'}
                      </span>
                      <span>·</span>
                      <span className="flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        {product.category}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Rating Badge */}
                {product.adminRating && product.adminRating > 0 && (
                  <div className="flex items-center gap-1 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-lg">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-300 font-mono">
                      {product.adminRating}.0
                    </span>
                  </div>
                )}
              </div>

              {/* Product Title & Code */}
              <div className="px-4 pt-3 pb-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                  {product.name}
                </h2>
                <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
                  <span className="font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-700 dark:text-slate-300 font-semibold">
                    SKU: {product.sku}
                  </span>
                  <span>·</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    স্টক: {product.stockQuantity} পিস
                  </span>
                </div>
              </div>

              {/* Product Image Carousel */}
              <div className="relative bg-slate-950 flex items-center justify-center min-h-[300px] sm:min-h-[380px] overflow-hidden group">
                <img
                  src={currentImage}
                  alt={product.name}
                  className="max-h-[460px] w-auto max-w-full object-contain mx-auto"
                  loading="lazy"
                />

                {/* Prev / Next buttons if multiple images */}
                {allImages.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => handlePrevImage(product.id, allImages.length, e)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-all opacity-80 group-hover:opacity-100"
                      aria-label="Previous Image"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleNextImage(product.id, allImages.length, e)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-all opacity-80 group-hover:opacity-100"
                      aria-label="Next Image"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-0.5 bg-black/70 backdrop-blur-xs text-white text-[11px] rounded-full font-mono">
                      {currentImgIndex + 1} / {allImages.length}
                    </div>
                  </>
                )}
              </div>

              {/* Price & Margins Section */}
              <div className="p-4 bg-slate-50/70 dark:bg-slate-800/40 border-y border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <span className="block text-[10px] text-slate-400 font-medium">হোলসেল বেস প্রাইস</span>
                    <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white font-mono">
                      {formatBdtPrice(product.resellerBasePriceBdt)}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <span className="block text-[10px] text-slate-400 font-medium">প্রস্তাবিত খুচরা মূল্য</span>
                    <span className="text-sm sm:text-base font-bold text-blue-600 dark:text-blue-400 font-mono">
                      {formatBdtPrice(product.suggestedCustomerPriceBdt)}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
                    <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">সম্ভাব্য লাভ</span>
                    <span className="text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                      +{formatBdtPrice(profitMargin)}
                    </span>
                  </div>
                </div>

                {/* Reseller Instructions if provided */}
                {product.resellerInstructions && (
                  <div className="mt-3 p-3 bg-amber-50/80 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
                    <span className="font-bold flex items-center gap-1 mb-0.5">
                      <Info className="w-3.5 h-3.5 text-amber-600" />
                      অ্যাডমিন টিপস ও নির্দেশনা:
                    </span>
                    <p className="whitespace-pre-line leading-relaxed">{product.resellerInstructions}</p>
                  </div>
                )}
              </div>

              {/* Description Snippet */}
              <div className="p-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {product.description || product.bengaliDescription}
              </div>

              {/* Actions Footer */}
              <div className="p-4 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectOrder(product)}
                  className="flex-1 min-w-[140px] flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm rounded-xl transition-colors shadow-sm"
                >
                  <ShoppingBag className="w-4 h-4" />
                  অর্ডার করুন
                </button>

                <button
                  type="button"
                  onClick={() => onSelectDetails(product)}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm rounded-xl transition-colors"
                >
                  <Info className="w-4 h-4" />
                  বিস্তারিত
                </button>

                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(product)}
                    title={
                      favoriteProductIds.includes(product.id)
                        ? 'ফেভারিট থেকে সরান'
                        : 'ফেভারিট লিস্টে যোগ করুন'
                    }
                    aria-label={
                      favoriteProductIds.includes(product.id)
                        ? 'Remove from favorites'
                        : 'Add to favorites'
                    }
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 font-semibold text-xs sm:text-sm rounded-xl transition-colors border cursor-pointer ${
                      favoriteProductIds.includes(product.id)
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        favoriteProductIds.includes(product.id)
                          ? 'text-rose-600 fill-rose-600'
                          : 'text-slate-500'
                      }`}
                    />
                    <span className="hidden sm:inline">ফেভারিট</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleCopyCaption(product)}
                  className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 font-semibold text-xs sm:text-sm rounded-xl transition-colors"
                  title="ক্যাপশন ও বিবরণ কপি করুন"
                >
                  {copiedId === product.id ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      কপি হয়েছে
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      ক্যাপশন কপি
                    </>
                  )}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {/* Load More Button */}
      {sortedNewProducts.length > displayCount && (
        <div className="text-center mt-6">
          <button
            type="button"
            onClick={() => setDisplayCount((prev) => prev + 10)}
            className="px-6 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-200 hover:bg-slate-50 transition-colors shadow-xs"
          >
            আরও নতুন প্রোডাক্ট লোড করুন ({sortedNewProducts.length - displayCount}টি বাকি)
          </button>
        </div>
      )}
    </div>
  );
}

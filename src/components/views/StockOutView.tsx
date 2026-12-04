import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Eye,
  Heart,
  PackageSearch,
  Search,
  Sparkles,
} from 'lucide-react';
import { KnownRoutePath, ProductCategory, ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import { isGenuineAdminProduct } from '../../services/adminService';
import { SmartImage } from '../common/SmartImage';

interface StockOutViewProps {
  products: ProductItem[];
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

export const StockOutView: React.FC<StockOutViewProps> = ({
  products,
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('All');

  const stockOutProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return products
      .filter((item) => {
        // STRICT REAL-PRODUCT-ONLY POLICY: Reject any demo, sample, or placeholder items
        if (!isGenuineAdminProduct(item)) {
          return false;
        }
        if (item.publicationStatus && item.publicationStatus !== 'published') {
          return false;
        }
        const isOut =
          item.stockStatus === 'out_of_stock' ||
          (typeof item.stockQuantity === 'number' && item.stockQuantity <= 0);
        if (!isOut) {
          return false;
        }
        if (selectedCategory !== 'All' && item.category !== selectedCategory) {
          return false;
        }
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          (item.subcategory && item.subcategory.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  }, [products, searchQuery, selectedCategory]);

  const categories = useMemo(() => {
    const hasRealFirestoreProducts = products.some((p) => !p.isSampleDemo);
    const baseOut = products.filter(
      (p) =>
        (!hasRealFirestoreProducts || !p.isSampleDemo) &&
        (!p.publicationStatus || p.publicationStatus === 'published') &&
        (p.stockStatus === 'out_of_stock' ||
          (typeof p.stockQuantity === 'number' && p.stockQuantity <= 0))
    );
    const unique = Array.from(new Set(baseOut.map((p) => p.category)));
    return ['All', ...unique] as ProductCategory[];
  }, [products]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-2xl font-black text-slate-900">
                  স্টক আউট প্রোডাক্ট লিস্ট (Stock Out Products)
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-extrabold">
                  {stockOutProducts.length}টি পণ্য
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500">
                অ্যাডমিন কর্তৃক স্টক আউট হিসেবে চিহ্নিত পণ্যসমূহ এখানে প্রদর্শিত হচ্ছে। পুনরায় স্টকে ফিরলে স্বয়ংক্রিয়ভাবে হোমপেজে অর্ডারের জন্য উন্মুক্ত হবে।
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>হোম পেজে ফিরে যান</span>
        </button>
      </div>

      {/* Search & Category Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="স্টক আউট প্রোডাক্টের নাম বা SKU দিয়ে খুঁজুন..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-[#064E3B] outline-none transition-colors"
          />
        </div>

        {categories.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#064E3B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat === 'All' ? 'সকল ক্যাটাগরি' : cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Product Grid or Empty State */}
      {stockOutProducts.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 sm:p-14 text-center space-y-4 shadow-xs">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              {searchQuery.trim()
                ? 'আপনার অনুসন্ধানের সাথে মিলে এমন কোনো স্টক আউট প্রোডাক্ট পাওয়া যায়নি'
                : 'বর্তমানে কোনো প্রোডাক্ট স্টক আউট নেই!'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              {searchQuery.trim()
                ? 'অন্য নাম বা SKU দিয়ে খুঁজুন অথবা ফিল্টার রিসেট করুন।'
                : 'সকল প্রকাশিত পণ্য বর্তমানে স্টকে উপলব্ধ রয়েছে এবং হোমপেজ থেকে সরাসরি অর্ডার করা যাবে।'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                }}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                ফিল্টার রিসেট করুন
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/products')}
              className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <PackageSearch className="w-4 h-4" />
              <span>অর্ডারযোগ্য সকল প্রোডাক্ট দেখুন</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3.5 md:gap-4">
          {stockOutProducts.map((product) => {
            const primaryImage =
              product.mainImage ||
              product.imageUrl ||
              product.additionalImages?.[0] ||
              '';
            const sizesText =
              product.availableSizes && product.availableSizes.length > 0
                ? product.availableSizes.join(', ')
                : 'Free Size';
            const colorsCount = product.availableColors?.length || 0;

            return (
              <article
                key={product.id}
                className="group bg-white rounded-xl sm:rounded-2xl border border-rose-200/80 overflow-hidden shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between"
              >
                <div>
                  {/* Image Container */}
                  <div
                    onClick={() => onSelectDetails(product)}
                    className="relative aspect-square w-full bg-slate-100 overflow-hidden cursor-pointer"
                  >
                    <SmartImage
                      src={primaryImage}
                      alt={product.name}
                      className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-slate-950/20 pointer-events-none" />

                    {/* Top Left Category Pill */}
                    <span className="mobile-card-badge absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 px-1.5 sm:px-2.5 py-0.5 rounded-md bg-slate-900/80 text-white text-[9px] sm:text-[10px] font-semibold backdrop-blur-xs">
                      {product.category}
                    </span>

                    {/* Prominent Stock Out Badge */}
                    <span className="mobile-card-badge absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[9px] sm:text-[11px] font-extrabold shadow-xs flex items-center gap-1">
                      <Ban className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                      <span>স্টক আউট</span>
                    </span>

                    {/* Bottom SKU Strip */}
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                      <span className="px-1.5 py-0.5 rounded bg-white/95 text-slate-800 font-mono text-[8px] sm:text-[10px] font-bold shadow-2xs truncate">
                        SKU: {product.sku}
                      </span>
                      {colorsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900/85 text-amber-300 text-[8px] sm:text-[10px] font-bold">
                          {colorsCount}টি রঙ
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Product Details Body */}
                  <div className="mobile-card-body p-2 sm:p-3.5 space-y-1.5">
                    <h2
                      onClick={() => onSelectDetails(product)}
                      className="mobile-card-title font-display font-bold text-slate-900 text-[11px] sm:text-sm line-clamp-2 leading-snug group-hover:text-[#064E3B] transition-colors cursor-pointer"
                      title={product.name}
                    >
                      {product.name}
                    </h2>

                    <div className="text-[9px] sm:text-[11px] text-slate-500 truncate">
                      সাইজ: <b className="text-slate-700">{sizesText}</b>
                    </div>

                    {/* Price Block */}
                    <div className="mobile-price-box pt-1 border-t border-slate-100 flex items-baseline justify-between gap-1">
                      <div>
                        <span className="text-[8px] sm:text-[10px] text-slate-400 block">
                          রিসেলার মূল্য
                        </span>
                        <span className="mobile-price-value font-mono-price text-xs sm:text-base font-black text-slate-700">
                          {formatBdtPrice(product.resellerBasePriceBdt)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[8px] sm:text-[10px] text-slate-400 block">
                          প্রস্তাবিত খুচরা
                        </span>
                        <span className="font-mono-price text-[10px] sm:text-xs font-bold text-slate-500">
                          {formatBdtPrice(product.suggestedCustomerPriceBdt)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Action Footer (No Active Order Button) */}
                <div className="p-2 sm:px-3.5 sm:pb-3.5 pt-0 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectDetails(product)}
                    className="flex-1 mobile-card-btn py-1.5 sm:py-2 px-2 rounded-lg sm:rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-[10px] sm:text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer min-w-0"
                  >
                    <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="truncate">বিস্তারিত</span>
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
                      className={`py-1.5 sm:py-2 px-2 rounded-lg sm:rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                        favoriteProductIds.includes(product.id)
                          ? 'bg-rose-50 border-rose-200 text-rose-600'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-600'
                      }`}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${
                          favoriteProductIds.includes(product.id)
                            ? 'fill-rose-600 text-rose-600'
                            : ''
                        }`}
                      />
                    </button>
                  )}

                  <button
                    type="button"
                    disabled
                    title="এই পণ্যটি বর্তমানে স্টক আউট রয়েছে"
                    className="flex-1 mobile-card-btn py-1.5 sm:py-2 px-2 rounded-lg sm:rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold text-[10px] sm:text-xs flex items-center justify-center gap-1 opacity-80 cursor-not-allowed min-w-0"
                  >
                    <Ban className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                    <span className="truncate">স্টক আউট</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

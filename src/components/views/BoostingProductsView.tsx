import React, { useMemo } from 'react';
import {
  Rocket,
  Flame,
  CheckCircle2,
  TrendingUp,
  ShoppingBag,
  Heart,
  Info,
  ShieldCheck,
  Package,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface BoostingProductsViewProps {
  products: ProductItem[];
  isLoading: boolean;
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
}

export function BoostingProductsView({
  products,
  isLoading,
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
}: BoostingProductsViewProps) {
  // Only products where admin enabled dedicated isBoosting (or fallback featured === true) and published
  const boostingProducts = useMemo(() => {
    return products.filter(
      (p) =>
        p.publicationStatus === 'published' &&
        (p.isBoosting === true || (p.isBoosting === undefined && p.featured === true))
    );
  }, [products]);

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Hero Header */}
      <div className="mb-6 bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 rounded-2xl p-5 text-white shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
              <Rocket className="w-7 h-7 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                  বুস্টিং প্রোডাক্ট হাব (Boosting Products)
                </h1>
                <span className="bg-amber-300 text-amber-950 text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full flex items-center gap-1">
                  <Flame className="w-3 h-3 fill-amber-950" />
                  HOT
                </span>
              </div>
              <p className="text-xs sm:text-sm text-amber-100 mt-1 max-w-2xl leading-relaxed">
                অ্যাডমিন কর্তৃক বিশেষভাবে নির্বাচিত উচ্চ চাহিদাসম্পন্ন, নিরবচ্ছিন্ন সাপ্লাই ও পর্যাপ্ত স্টকযুক্ত পণ্য—যা ফেসবুক পেইড মার্কেটিং বা বিজ্ঞাপনে সর্বোচ্চ বিক্রয় এনে দিতে সক্ষম।
              </p>
            </div>
          </div>
        </div>

        {/* Feature Badges */}
        <div className="mt-4 pt-3 border-t border-white/20 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-amber-50">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-amber-300" />
            <span>পর্যাপ্ত মজুত নিশ্চয়তা</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-300" />
            <span>নিয়মিত কারখানায় রি-স্টক</span>
          </div>
          <div className="flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-amber-300" />
            <span>উচ্চ কনভার্সন রেট</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-amber-300" />
            <span>একযোগে মাল্টি-রিসেলিং উপযোগী</span>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 animate-pulse space-y-3"
            >
              <div className="h-44 bg-slate-200 dark:bg-slate-800 rounded-xl" />
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
              <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && boostingProducts.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 max-w-xl mx-auto">
          <Rocket className="w-12 h-12 text-amber-400 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
            বর্তমানে কোন বুস্টিং প্রোডাক্ট নির্ধারিত নেই
          </h3>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            অ্যাডমিন প্যানেল থেকে যে পণ্যগুলোতে পর্যাপ্ত স্টক ও হাই-ডিমান্ড রয়েছে সেগুলোকে "বুস্টিং প্রোডাক্ট" হিসেবে মার্ক করার সাথে সাথেই তা এখানে প্রদর্শিত হবে।
          </p>
        </div>
      )}

      {/* Product Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {boostingProducts.map((product) => {
          const profit = Math.max(
            0,
            product.suggestedCustomerPriceBdt - product.resellerBasePriceBdt
          );

          return (
            <div
              key={product.id}
              className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-amber-400 dark:hover:border-amber-600 transition-all duration-150 overflow-hidden flex flex-col shadow-xs hover:shadow-md"
            >
              {/* Image & Badge */}
              <div className="relative aspect-square bg-slate-950 flex items-center justify-center overflow-hidden">
                <img
                  src={product.mainImage}
                  alt={product.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />
                <span className="absolute top-2 left-2 bg-amber-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 shadow-xs">
                  <Rocket className="w-3 h-3" />
                  বুস্টিং পণ্য
                </span>
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(product);
                    }}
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
                    className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                  >
                    <Heart
                      className={`w-4 h-4 transition-colors ${
                        favoriteProductIds.includes(product.id)
                          ? 'text-rose-600 fill-rose-600'
                          : 'text-slate-600 hover:text-rose-600'
                      }`}
                    />
                  </button>
                )}
                <span className="absolute bottom-2 right-2 bg-black/75 backdrop-blur-xs text-white text-[10px] font-mono px-2 py-0.5 rounded-md">
                  স্টক: {product.stockQuantity}
                </span>
              </div>

              {/* Body */}
              <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between">
                <div>
                  <span className="text-[10px] font-mono text-slate-400 block mb-0.5 truncate">
                    SKU: {product.sku}
                  </span>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug group-hover:text-amber-600 dark:group-hover:text-amber-400">
                    {product.name}
                  </h3>
                </div>

                {/* Price & Margins */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-slate-400">বেস রেট:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                      {formatBdtPrice(product.resellerBasePriceBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs mt-0.5">
                    <span className="text-[11px] text-slate-400">খুচরা বিক্রয়:</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400 font-mono">
                      {formatBdtPrice(product.suggestedCustomerPriceBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs mt-1 pt-1 border-t border-dashed border-slate-200 dark:border-slate-700">
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">সম্ভাব্য লাভ:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                      +{formatBdtPrice(profit)}
                    </span>
                  </div>

                  {/* Buttons */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectDetails(product)}
                      className="py-1.5 px-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center justify-center gap-1 transition-colors"
                    >
                      <Info className="w-3.5 h-3.5" />
                      বিস্তারিত
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectOrder(product)}
                      className="py-1.5 px-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1 transition-colors shadow-xs"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      অর্ডার
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

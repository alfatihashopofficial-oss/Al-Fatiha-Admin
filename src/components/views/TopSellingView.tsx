import React, { useEffect, useState, useMemo } from 'react';
import {
  TrendingUp,
  Award,
  Flame,
  CheckCircle,
  Heart,
  ShoppingBag,
  Info,
  Clock,
  ShieldCheck,
  Package,
} from 'lucide-react';
import { ProductItem } from '../../types/commerce';
import { formatBdtPrice } from '../../services/firebaseArchitecture';

interface TopSellingViewProps {
  products: ProductItem[];
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
}

interface TopSellingItem {
  productId: string;
  deliveredQuantity: number;
}

export function TopSellingView({
  products,
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
}: TopSellingViewProps) {
  const [salesData, setSalesData] = useState<TopSellingItem[]>([]);
  const [isLoadingSales, setIsLoadingSales] = useState(true);

  // Fetch verified delivered sales counts from server aggregation endpoint
  useEffect(() => {
    let isMounted = true;
    setIsLoadingSales(true);

    fetch('/api/products/top-selling')
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load top selling aggregation');
        return res.json();
      })
      .then((data: { items: TopSellingItem[] }) => {
        if (isMounted) {
          setSalesData(Array.isArray(data?.items) ? data.items : []);
          setIsLoadingSales(false);
        }
      })
      .catch(() => {
        // Fallback: server may be starting up or in test environment
        if (isMounted) {
          setSalesData([]);
          setIsLoadingSales(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Map and filter products that have >= 10 verified delivered units
  const qualifiedTopSellers = useMemo(() => {
    const salesMap = new Map<string, number>();
    salesData.forEach((s) => {
      salesMap.set(s.productId, s.deliveredQuantity);
    });

    const result: Array<{
      product: ProductItem;
      deliveredQuantity: number;
      rank: number;
    }> = [];

    // Filter products that exist, are published, and have deliveredQuantity >= 10
    products.forEach((prod) => {
      const delivered = salesMap.get(prod.id) || 0;
      if (delivered >= 10 && prod.publicationStatus === 'published') {
        result.push({
          product: prod,
          deliveredQuantity: delivered,
          rank: 0,
        });
      }
    });

    // Rank descending by delivered quantity
    result.sort((a, b) => b.deliveredQuantity - a.deliveredQuantity);
    result.forEach((item, idx) => {
      item.rank = idx + 1;
    });

    return result;
  }, [products, salesData]);

  return (
    <div className="w-full max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
      {/* Header */}
      <div className="mb-6 bg-gradient-to-r from-rose-600 via-pink-600 to-amber-600 rounded-2xl p-5 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center shrink-0">
            <TrendingUp className="w-7 h-7 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                টপ সেলিং প্রোডাক্ট (Top Selling Products)
              </h1>
              <span className="bg-white/20 text-white text-[11px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                <Award className="w-3 h-3" />
                যাচাইকৃত বিক্রয়
              </span>
            </div>
            <p className="text-xs sm:text-sm text-rose-100 mt-1 max-w-2xl leading-relaxed">
              শুধুমাত্র সফলভাবে ডেলিভারি সম্পন্ন হওয়া (Delivered Status) এবং ন্যূনতম ১০টি ইউনিট বিক্রিত পণ্যের লাইভ র‍্যাংকিং তালিকা।
            </p>
          </div>
        </div>

        {/* Business Rule Notice */}
        <div className="mt-4 pt-3 border-t border-white/20 flex flex-wrap items-center gap-4 text-xs text-rose-50">
          <div className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-amber-300" />
            <span>যোগ্যতা: ন্যূনতম ১০টি সফল ডেলিভারি</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-300" />
            <span>বাতিল বা রিটার্ন অর্ডার বাদ দেওয়া হয়েছে</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Flame className="w-4 h-4 text-amber-300" />
            <span>সর্বোচ্চ বিক্রিত পণ্য শীর্ষে অবস্থান করে</span>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {isLoadingSales && (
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

      {/* Empty State when no product has reached 10 delivered units */}
      {!isLoadingSales && qualifiedTopSellers.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 max-w-xl mx-auto shadow-xs">
          <div className="w-14 h-14 bg-amber-50 dark:bg-amber-950/50 rounded-2xl flex items-center justify-center mx-auto mb-3 text-amber-600 dark:text-amber-400">
            <Award className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
            বর্তমানে কোনো পণ্য ১০টি সফল ডেলিভারি অতিক্রম করেনি
          </h3>
          <p className="text-xs text-slate-500 mt-2 leading-relaxed">
            বিজনেস রুলস অনুযায়ী, টপ সেলিং তালিকায় যুক্ত হওয়ার জন্য একটি পণ্যের কমপক্ষে <strong>১০টি ইউনিট সফলভাবে গ্রাহকের কাছে ডেলিভারি সম্পন্ন</strong> হতে হয়। পেন্ডিং, প্রসেসিং অথবা ক্যান্সেলড অর্ডার এতে গণনা করা হয় না। অর্ডার সফলভাবে ডেলিভারি হওয়ার সাথে সাথেই পণ্যটি স্বয়ংক্রিয়ভাবে এখানে স্থান পাবে।
          </p>
        </div>
      )}

      {/* Top Sellers Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {qualifiedTopSellers.map(({ product, deliveredQuantity, rank }) => {
          const profit = Math.max(
            0,
            product.suggestedCustomerPriceBdt - product.resellerBasePriceBdt
          );

          return (
            <div
              key={product.id}
              className="group bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-rose-400 dark:hover:border-rose-600 transition-all duration-150 overflow-hidden flex flex-col shadow-xs hover:shadow-md"
            >
              {/* Product Image & Badges */}
              <div className="relative aspect-square bg-slate-950 flex items-center justify-center overflow-hidden">
                <img
                  src={product.mainImage}
                  alt={product.name}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />

                {/* Rank Badge */}
                <span
                  className={`absolute top-2 left-2 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-sm ${
                    rank === 1
                      ? 'bg-amber-500'
                      : rank === 2
                      ? 'bg-slate-400'
                      : rank === 3
                      ? 'bg-amber-700'
                      : 'bg-rose-600'
                  }`}
                >
                  <Award className="w-3 h-3" />#{rank} Top Seller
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

                {/* Delivered Count Badge */}
                <span className="absolute bottom-2 right-2 bg-black/80 backdrop-blur-xs text-emerald-400 text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                  <CheckCircle className="w-3 h-3 text-emerald-400" />
                  {deliveredQuantity}টি ডেলিভার্ড
                </span>
              </div>

              {/* Card Body */}
              <div className="p-3 sm:p-4 flex-1 flex flex-col justify-between">
                <div>
                  <span className="text-[10px] font-mono text-slate-400 block mb-0.5 truncate">
                    SKU: {product.sku}
                  </span>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white line-clamp-2 leading-snug group-hover:text-rose-600 dark:group-hover:text-rose-400">
                    {product.name}
                  </h3>
                </div>

                {/* Pricing & Margins */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-slate-400">হোলসেল বেস:</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                      {formatBdtPrice(product.resellerBasePriceBdt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs mt-0.5">
                    <span className="text-[11px] text-slate-400">বিক্রয় মূল্য:</span>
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

                  {/* Actions */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectDetails(product)}
                      className="py-1.5 px-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg flex items-center justify-center gap-1 transition-colors"
                    >
                      <Info className="w-3.5 h-3.5" />
                      বিস্তারিত
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectOrder(product)}
                      className="py-1.5 px-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1 transition-colors shadow-xs"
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  Grid,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { ProductCategory, ProductItem } from '../../types/commerce';
import { PRODUCT_CATEGORIES } from '../../services/demoCatalogData';
import { isGenuineAdminProduct } from '../../services/adminService';
import { ProductCard } from './ProductCard';

interface ProductGridProps {
  products: ProductItem[];
  selectedCategory: ProductCategory;
  onSelectCategory: (category: ProductCategory) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
  favoriteProductIds?: string[];
  onToggleFavorite?: (product: ProductItem) => void;
  onRequestImageDownload?: (product: ProductItem) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
  isLoading?: boolean;
  errorMessage?: string | null;
  showCategoryBar?: boolean;
  showFeaturedSection?: boolean;
  hideProductImages?: boolean;
  hideCatalogFilterSection?: boolean;
  enableInfiniteScroll?: boolean;
  enabledCategories?: Exclude<ProductCategory, 'All'>[];
}

type SortOption = 'newest' | 'price-asc' | 'price-desc';

const PAGE_SIZE = 24;

export const ProductGrid: React.FC<ProductGridProps> = ({
  products,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  onSelectDetails,
  onSelectOrder,
  favoriteProductIds = [],
  onToggleFavorite,
  onRequestImageDownload,
  onShowToast,
  isLoading = false,
  errorMessage = null,
  showCategoryBar = true,
  showFeaturedSection = true,
  hideProductImages = false,
  hideCatalogFilterSection = false,
  enableInfiniteScroll = false,
  enabledCategories,
}) => {
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  // Reset pagination when category, subcategory, search, or sorting changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [selectedCategory, selectedSubcategory, searchQuery, sortBy]);

  const visibleCategories: ProductCategory[] = useMemo(() => {
    if (enabledCategories && enabledCategories.length > 0) {
      return ['All', ...enabledCategories];
    }
    return PRODUCT_CATEGORIES;
  }, [enabledCategories]);

  const availableSubcategories = useMemo(() => {
    const base =
      selectedCategory === 'All'
        ? products
        : products.filter((p) => p.category === selectedCategory);
    const subs = Array.from(new Set(base.map((p) => p.subcategory).filter(Boolean)));
    return ['All', ...subs];
  }, [products, selectedCategory]);

  const handleCategoryClick = (category: ProductCategory) => {
    onSelectCategory(category);
    setSelectedSubcategory('All');
  };

  const filteredAndSortedProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = products.filter((item) => {
      // STRICT REAL-PRODUCT-ONLY POLICY: Reject any demo, sample, or placeholder items
      if (!isGenuineAdminProduct(item)) {
        return false;
      }
      if (item.publicationStatus && item.publicationStatus !== 'published') {
        return false;
      }
      if (
        item.stockStatus === 'out_of_stock' ||
        (typeof item.stockQuantity === 'number' && item.stockQuantity <= 0)
      ) {
        return false;
      }
      if (
        enabledCategories &&
        enabledCategories.length > 0 &&
        !enabledCategories.includes(item.category as Exclude<ProductCategory, 'All'>)
      ) {
        return false;
      }
      const matchesCategory =
        selectedCategory === 'All' || item.category === selectedCategory;
      const matchesSubcategory =
        selectedSubcategory === 'All' || item.subcategory === selectedSubcategory;

      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.subcategory.toLowerCase().includes(q) ||
        (item.bengaliSubtitle && item.bengaliSubtitle.toLowerCase().includes(q)) ||
        (item.bengaliDescription && item.bengaliDescription.toLowerCase().includes(q)) ||
        (item.englishDescription && item.englishDescription.toLowerCase().includes(q)) ||
        item.shortDescription.toLowerCase().includes(q);

      return matchesCategory && matchesSubcategory && matchesQuery;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'price-asc') {
        return a.resellerBasePriceBdt - b.resellerBasePriceBdt;
      }
      if (sortBy === 'price-desc') {
        return b.resellerBasePriceBdt - a.resellerBasePriceBdt;
      }
      return (b.createdAt || b.updatedAt || '').localeCompare(
        a.createdAt || a.updatedAt || ''
      );
    });
  }, [
    products,
    selectedCategory,
    selectedSubcategory,
    searchQuery,
    sortBy,
    enabledCategories,
  ]);

  const displayedProducts = useMemo(
    () => filteredAndSortedProducts.slice(0, visibleCount),
    [filteredAndSortedProducts, visibleCount]
  );

  useEffect(() => {
    if (!enableInfiniteScroll || filteredAndSortedProducts.length <= visibleCount) {
      return;
    }
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => prev + PAGE_SIZE);
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [enableInfiniteScroll, filteredAndSortedProducts.length, visibleCount]);

  const featuredProducts = useMemo(
    () => filteredAndSortedProducts.filter((p) => p.featured),
    [filteredAndSortedProducts]
  );

  return (
    <section
      id="catalog-section"
      aria-label="Product catalog"
      className={`max-w-7xl mx-auto px-2.5 sm:px-6 ${
        hideCatalogFilterSection ? 'pt-1 sm:pt-2' : 'pt-5 sm:pt-6'
      } pb-12 overflow-x-clip`}
    >
      {/* Top Filter & Search Bar */}
      {!hideCatalogFilterSection && (
        <div className="flex flex-col gap-3.5 sm:gap-4 pb-5 sm:pb-6 border-b border-slate-200/80">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                <span>Al Fatiha Product Catalog</span>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-800 font-semibold">
                  Live Published Products (BDT ৳)
                </span>
              </div>
              <h2 className="font-display text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
                প্রোডাক্ট ক্যাটালগ ও রিসেলার কালেকশন
              </h2>
            </div>

            {/* Search & Sort Controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
              {/* Search Filter Input */}
              <div className="relative flex-1 sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="নাম, বিবরণ বা SKU দিয়ে খুঁজুন..."
                  aria-label="Search products by name or description"
                  className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-700 transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Sort Select & Mobile 3-Column Indicator */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:flex-initial flex items-center">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 absolute left-3 pointer-events-none" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Sort products"
                    className="w-full sm:w-auto min-h-[42px] pl-8 pr-7 py-2 bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:border-emerald-700"
                  >
                    <option value="newest">সর্বশেষ সংযোজন (Newest)</option>
                    <option value="price-asc">মূল্য: কম থেকে বেশি (Low to High)</option>
                    <option value="price-desc">মূল্য: বেশি থেকে কম (High to Low)</option>
                  </select>
                </div>

                <div
                  className="flex sm:hidden items-center gap-1 px-2.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-[11px] font-bold text-[#064E3B] shrink-0"
                  title="মোবাইল ৩ কলাম গ্রিড"
                >
                  <Grid className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{filteredAndSortedProducts.length}টি পণ্য</span>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Category Segmented Filter Controls */}
          {showCategoryBar !== false && (
            <div className="flex items-center justify-between gap-3 overflow-x-auto pb-1 no-scrollbar">
              <div
                role="tablist"
                aria-label="Filter products by category"
                className="flex items-center gap-1.5 p-1 bg-slate-200/70 rounded-xl shrink-0"
              >
                {visibleCategories.map((category) => {
                  const isActive = selectedCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => handleCategoryClick(category)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      {category}
                    </button>
                  );
                })}
              </div>

              <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap shrink-0">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <span className="font-mono-price font-semibold text-slate-800">
                  {filteredAndSortedProducts.length}
                </span>
                <span>টি প্রোডাক্ট</span>
              </div>
            </div>
          )}

          {/* Subcategory Filter Bar */}
          {showCategoryBar !== false && availableSubcategories.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5">
              <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">
                সাব-ক্যাটাগরি:
              </span>
              {availableSubcategories.map((sub) => {
                const active = selectedSubcategory === sub;
                return (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => setSelectedSubcategory(sub)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-amber-50 border-amber-400 text-amber-950 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {sub === 'All' ? 'সকল সাব-ক্যাটাগরি' : sub}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Featured Products Highlight Section (Controlled via Admin Panel / route props) */}
      {showFeaturedSection !== false &&
        !isLoading &&
        selectedCategory === 'All' &&
        !searchQuery.trim() &&
        featuredProducts.length > 0 && (
          <div
            className={`${
              hideCatalogFilterSection ? 'mt-0' : 'mt-5 sm:mt-6'
            } mb-7 sm:mb-8 p-3 sm:p-5 rounded-2xl bg-[#FFFBEB]/80 border border-amber-300/80 space-y-3.5 sm:space-y-4`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    ফিচার্ড ও টপ রিসেলার প্রোডাক্ট ({featuredProducts.length})
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    নির্বাচিত বিশেষ প্রোডাক্ট কালেকশন
                  </p>
                </div>
              </div>
            </div>
            <div className="mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3.5 lg:gap-4 items-stretch">
              {featuredProducts.slice(0, 6).map((product, idx) => (
                <ProductCard
                  key={`featured-${product.id}`}
                  product={product}
                  sequenceNumber={idx + 1}
                  compactMobile={true}
                  hideImage={hideProductImages}
                  isPriority={idx < 4}
                  isFavorite={favoriteProductIds.includes(product.id)}
                  onToggleFavorite={onToggleFavorite}
                  onRequestImageDownload={onRequestImageDownload}
                  onShowToast={onShowToast}
                  onSelectDetails={onSelectDetails}
                  onSelectOrder={onSelectOrder}
                />
              ))}
            </div>
          </div>
        )}

      {/* Error State */}
      {errorMessage && (
        <div className="mt-6 p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3 text-xs sm:text-sm text-rose-900">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">প্রোডাক্ট লোড করতে সমস্যা হয়েছে</p>
            <p className="text-rose-700 mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Loading Skeleton State (3 Columns on Mobile, 4 on Tablet, 5 on Desktop) */}
      {isLoading ? (
        <div
          className={`${
            hideCatalogFilterSection && showFeaturedSection === false ? 'mt-0' : 'mt-5'
          } mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3.5 lg:gap-4`}
        >
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden p-2 sm:p-3.5 space-y-2 animate-pulse"
            >
              {!hideProductImages && (
                <div className="w-full aspect-square sm:aspect-[4/3] bg-slate-200 rounded-lg" />
              )}
              <div className="h-3 w-4/5 bg-slate-200 rounded" />
              <div className="h-4 w-1/2 bg-slate-200 rounded" />
              <div className="h-7 w-full bg-slate-200 rounded-lg" />
            </div>
          ))}
        </div>
      ) : filteredAndSortedProducts.length > 0 ? (
        <>
          <div
            className={`${
              hideCatalogFilterSection && showFeaturedSection === false
                ? 'mt-0'
                : 'mt-4 sm:mt-5'
            } mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3.5 lg:gap-4 items-stretch`}
          >
            {displayedProducts.map((product, idx) => (
              <ProductCard
                key={product.id}
                product={product}
                sequenceNumber={idx + 1}
                compactMobile={true}
                hideImage={hideProductImages}
                isPriority={idx < 6}
                isFavorite={favoriteProductIds.includes(product.id)}
                onToggleFavorite={onToggleFavorite}
                onRequestImageDownload={onRequestImageDownload}
                onShowToast={onShowToast}
                onSelectDetails={onSelectDetails}
                onSelectOrder={onSelectOrder}
              />
            ))}
          </div>

          {filteredAndSortedProducts.length > visibleCount && (
            <div
              ref={loadMoreSentinelRef}
              className="mt-6 sm:mt-8 flex justify-center"
            >
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#064E3B] text-white text-xs sm:text-sm font-semibold hover:bg-[#04281E] active:scale-98 transition shadow-sm"
              >
                <span>আরও পণ্য দেখুন ({filteredAndSortedProducts.length - visibleCount}টি বাকি)</span>
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="mt-8 bg-white rounded-xl border border-slate-200 p-8 text-center max-w-md mx-auto">
          <h3 className="text-base font-semibold text-slate-900">
            কোনো প্রোডাক্ট পাওয়া যায়নি (No Matching Products)
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            "{searchQuery}" বা নির্বাচিত ফিল্টারে কোনো প্রোডাক্ট পাওয়া যায়নি।
          </p>
          <button
            type="button"
            onClick={() => {
              onSelectCategory('All');
              setSelectedSubcategory('All');
              onSearchChange('');
            }}
            className="mt-4 min-h-[42px] px-4 py-2 rounded-lg bg-[#064E3B] text-white text-xs font-semibold hover:bg-[#04281E] transition-colors"
          >
            ফিল্টার রিসেট করুন (Reset Filters)
          </button>
        </div>
      )}
    </section>
  );
};


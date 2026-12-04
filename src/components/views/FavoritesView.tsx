import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Eye,
  Heart,
  ShoppingBag,
  ArrowRight,
  PackageSearch,
  Sparkles,
  Trash2,
  Lock,
} from 'lucide-react';
import {
  AuthSessionState,
  FranchisingItem,
  FreelancingItem,
  KnownRoutePath,
  ProductItem,
} from '../../types/commerce';
import {
  FavoriteItemSource,
  ResolvedFavoriteEntry,
  UserFavoriteRecord,
  resolveGlobalFavorites,
} from '../../services/favoritesService';
import { formatBdtPrice } from '../../services/firebaseArchitecture';
import { ProductCard } from '../products/ProductCard';

interface FavoritesViewProps {
  products: ProductItem[];
  freelancingItems?: FreelancingItem[];
  franchisingItems?: FranchisingItem[];
  favoriteProductIds: string[];
  favoriteRecords?: UserFavoriteRecord[];
  authSession: AuthSessionState;
  onToggleFavorite: (product: ProductItem) => void;
  onToggleFavoriteFreelancing?: (item: FreelancingItem) => void;
  onToggleFavoriteFranchising?: (item: FranchisingItem) => void;
  onSelectDetails: (product: ProductItem) => void;
  onSelectOrder: (product: ProductItem) => void;
  onSelectFreelancingDetails?: (item: FreelancingItem) => void;
  onSelectFreelancingOrder?: (item: FreelancingItem) => void;
  onSelectFranchisingDetails?: (item: FranchisingItem) => void;
  onRequestImageDownload?: (product: ProductItem) => void;
  onShowToast?: (type: 'success' | 'error' | 'info', text: string) => void;
  onNavigate: (path: KnownRoutePath) => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  products,
  freelancingItems = [],
  franchisingItems = [],
  favoriteProductIds,
  favoriteRecords = [],
  authSession,
  onToggleFavorite,
  onToggleFavoriteFreelancing,
  onToggleFavoriteFranchising,
  onSelectDetails,
  onSelectOrder,
  onSelectFreelancingDetails,
  onSelectFreelancingOrder,
  onSelectFranchisingDetails,
  onRequestImageDownload,
  onShowToast,
  onNavigate,
}) => {
  const [sourceFilter, setSourceFilter] = useState<'all' | FavoriteItemSource>('all');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Resolve all favorited items across regular Dropshipping products, Freelancing Hub, and Franchising
  const allFavoriteEntries = useMemo<ResolvedFavoriteEntry[]>(() => {
    return resolveGlobalFavorites({
      favoriteIds: favoriteProductIds,
      favoriteRecords,
      products,
      freelancingItems,
      franchisingItems,
    });
  }, [
    favoriteProductIds,
    favoriteRecords,
    products,
    freelancingItems,
    franchisingItems,
  ]);

  const countsBySource = useMemo(() => {
    let product = 0;
    let freelancing = 0;
    let franchising = 0;
    for (const entry of allFavoriteEntries) {
      if (entry.source === 'product') product += 1;
      else if (entry.source === 'freelancing') freelancing += 1;
      else if (entry.source === 'franchising') franchising += 1;
    }
    return { product, freelancing, franchising };
  }, [allFavoriteEntries]);

  const visibleEntries = useMemo(() => {
    if (sourceFilter === 'all') return allFavoriteEntries;
    return allFavoriteEntries.filter((entry) => entry.source === sourceFilter);
  }, [allFavoriteEntries, sourceFilter]);

  const isLoggedIn = authSession.isAuthenticated && !authSession.isTemporaryDemoState;

  const handleRemoveEntry = (entry: ResolvedFavoriteEntry) => {
    if (entry.source === 'product' && entry.product) {
      onToggleFavorite(entry.product);
      return;
    }
    if (entry.source === 'freelancing' && entry.freelancingItem) {
      if (onToggleFavoriteFreelancing) {
        onToggleFavoriteFreelancing(entry.freelancingItem);
      } else {
        onToggleFavorite({
          id: entry.freelancingItem.itemId,
          name: entry.freelancingItem.name,
        } as ProductItem);
      }
      return;
    }
    if (entry.source === 'franchising' && entry.franchisingItem) {
      if (onToggleFavoriteFranchising) {
        onToggleFavoriteFranchising(entry.franchisingItem);
      } else {
        onToggleFavorite({
          id: entry.franchisingItem.itemId,
          name: entry.franchisingItem.name,
        } as ProductItem);
      }
    }
  };

  const handleOpenDetails = (entry: ResolvedFavoriteEntry) => {
    if (entry.source === 'product' && entry.product) {
      onSelectDetails(entry.product);
      return;
    }
    if (entry.source === 'freelancing' && entry.freelancingItem) {
      if (onSelectFreelancingDetails) {
        onSelectFreelancingDetails(entry.freelancingItem);
      } else {
        onNavigate('/services/freelancing');
      }
      return;
    }
    if (entry.source === 'franchising' && entry.franchisingItem) {
      if (onSelectFranchisingDetails) {
        onSelectFranchisingDetails(entry.franchisingItem);
      } else {
        onNavigate('/services/franchising');
      }
    }
  };

  const handleOrderEntry = (entry: ResolvedFavoriteEntry) => {
    if (!entry.isAvailable) return;
    if (entry.source === 'product' && entry.product) {
      onSelectOrder(entry.product);
      return;
    }
    if (entry.source === 'freelancing' && entry.freelancingItem) {
      if (onSelectFreelancingOrder) {
        onSelectFreelancingOrder(entry.freelancingItem);
      } else if (onSelectFreelancingDetails) {
        onSelectFreelancingDetails(entry.freelancingItem);
      } else {
        onNavigate('/services/freelancing');
      }
      return;
    }
    if (entry.source === 'franchising' && entry.franchisingItem) {
      if (onSelectFranchisingDetails) {
        onSelectFranchisingDetails(entry.franchisingItem);
      } else {
        onNavigate('/services/franchising');
      }
    }
  };

  const activeSourceTypesCount = [
    countsBySource.product > 0,
    countsBySource.freelancing > 0,
    countsBySource.franchising > 0,
  ].filter(Boolean).length;

  return (
    <div className="min-h-screen bg-slate-50 py-6 sm:py-8">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        {/* Page Header */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 mb-1.5">
                <Heart className="w-4 h-4 fill-rose-600 text-rose-600" />
                <span>কেন্দ্রীয় ফেভারিট লিস্ট (Global Favorites)</span>
              </div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-display font-bold text-slate-900 tracking-tight">
                আমার ফেভারিট প্রোডাক্টস (My Saved Favorites)
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-2xl leading-relaxed">
                সকল ক্যাটাগরির প্রোডাক্ট এবং ফ্রিল্যান্সিং হাবের ডিজিটাল প্রোডাক্ট ও সার্ভিসসমূহ এখানে একসাথে সংরক্ষিত রয়েছে। এখান থেকেই বিস্তারিত দেখুন অথবা সরাসরি অর্ডার করুন।
              </p>
            </div>

            {isLoggedIn && (
              <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                <span className="px-3.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs sm:text-sm font-bold flex items-center gap-1.5 tabular-nums">
                  <Heart className="w-4 h-4 fill-rose-600 text-rose-600" />
                  <span>{allFavoriteEntries.length}টি আইটেম সংরক্ষিত</span>
                </span>
              </div>
            )}
          </div>

          {/* Section Filter Tabs when user has items from multiple sections */}
          {isLoggedIn && activeSourceTypesCount > 1 && (
            <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setSourceFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  sourceFilter === 'all'
                    ? 'bg-[#064E3B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                সবগুলো ({allFavoriteEntries.length})
              </button>
              {countsBySource.product > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('product')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    sourceFilter === 'product'
                      ? 'bg-[#064E3B] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  ড্রপশিপিং প্রোডাক্ট ({countsBySource.product})
                </button>
              )}
              {countsBySource.freelancing > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('freelancing')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    sourceFilter === 'freelancing'
                      ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] text-white'
                      : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  ফ্রিল্যান্সিং হাব ({countsBySource.freelancing})
                </button>
              )}
              {countsBySource.franchising > 0 && (
                <button
                  type="button"
                  onClick={() => setSourceFilter('franchising')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    sourceFilter === 'franchising'
                      ? 'bg-[#064E3B] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  ফ্র্যাঞ্চাইজিং ({countsBySource.franchising})
                </button>
              )}
            </div>
          )}
        </div>

        {/* State 1: User Not Logged In */}
        {!isLoggedIn ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 text-center max-w-lg mx-auto shadow-sm space-y-4">
            <div className="w-16 h-16 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <Lock className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                লগইন করা আবশ্যক (Login Required)
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                আপনার নিজস্ব ফেভারিট প্রোডাক্ট সংরক্ষণ এবং প্রতিটি ডিভাইসে সুরক্ষিতভাবে সিঙ্ক করতে অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-semibold transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>লগইন করুন (Login)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/register')}
                className="w-full sm:w-auto px-6 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                নতুন অ্যাকাউন্ট তৈরি করুন
              </button>
            </div>
          </div>
        ) : allFavoriteEntries.length === 0 ? (
          /* State 2: Logged In, but 0 Favorites */
          <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-14 text-center max-w-xl mx-auto shadow-sm space-y-4">
            <div className="w-20 h-20 rounded-full bg-rose-50 border border-rose-100 text-rose-500 flex items-center justify-center mx-auto">
              <Heart className="w-10 h-10 stroke-[1.5]" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                আপনার ফেভারিট লিস্ট এখনো খালি রয়েছে
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                যেকোনো ক্যাটাগরি বা ফ্রিল্যান্সিং হাব ব্রাউজ করার সময় প্রোডাক্টের হার্ট (<Heart className="w-3.5 h-3.5 inline text-rose-600" />) আইকনে ট্যাপ করে আপনার পছন্দের প্রোডাক্ট সংরক্ষণ করুন।
              </p>
            </div>

            <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/products')}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <PackageSearch className="w-4 h-4" />
                <span>সকল প্রোডাক্ট দেখুন</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/services/freelancing')}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#D97706] hover:to-[#EA580C] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
              >
                <Briefcase className="w-4 h-4" />
                <span>ফ্রিল্যান্সিং হাব দেখুন</span>
              </button>
            </div>
          </div>
        ) : (
          /* State 3: Display Unified Favorited Products Grid */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1">
              <span>
                মোট <strong className="text-slate-800">{visibleEntries.length}</strong>টি পছন্দের আইটেম প্রদর্শিত হচ্ছে
              </span>
              <span className="text-emerald-700 font-semibold">
                ✓ প্রোডাক্ট কার্ডে ক্লিক করে বিস্তারিত ও সরাসরি অর্ডার করুন
              </span>
            </div>

            <div className="mobile-product-grid-3col grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3.5 lg:gap-4 items-stretch">
              {visibleEntries.map((entry, idx) => {
                if (entry.source === 'product' && entry.product) {
                  return (
                    <div key={`fav-${entry.id}`} className="relative flex flex-col min-w-0">
                      <ProductCard
                        product={entry.product}
                        sequenceNumber={idx + 1}
                        compactMobile={true}
                        isFavorite={true}
                        isPriority={idx < 6}
                        onToggleFavorite={onToggleFavorite}
                        onSelectDetails={onSelectDetails}
                        onSelectOrder={onSelectOrder}
                        onRequestImageDownload={onRequestImageDownload}
                        onShowToast={onShowToast}
                      />

                      <button
                        type="button"
                        onClick={() => handleRemoveEntry(entry)}
                        className="mt-1.5 py-1 px-2 text-[10px] sm:text-[11px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center justify-center gap-1 transition-colors self-center cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3 text-rose-500 shrink-0" />
                        <span className="truncate">মুছুন</span>
                      </button>
                    </div>
                  );
                }

                // Freelancing Hub or Franchising item card
                const hasValidImage =
                  Boolean(entry.imageUrl) && !brokenImages[entry.imageUrl];
                const isFreelancing = entry.source === 'freelancing';
                const sourceLabel = isFreelancing
                  ? 'ফ্রিল্যান্সিং হাব'
                  : 'ফ্র্যাঞ্চাইজিং';

                return (
                  <div key={`fav-${entry.id}`} className="relative flex flex-col min-w-0">
                    <article className="group min-w-0 w-full h-full bg-white rounded-xl border border-slate-200/90 overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md relative">
                      {/* Image Container */}
                      <div
                        onClick={() => handleOpenDetails(entry)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpenDetails(entry);
                          }
                        }}
                        aria-label={`View details for ${entry.name}`}
                        className="w-full aspect-square sm:aspect-[4/3] cursor-pointer overflow-hidden bg-slate-950 relative shrink-0"
                      >
                        {hasValidImage ? (
                          <img
                            src={entry.imageUrl}
                            alt={entry.name}
                            loading={idx < 6 ? 'eager' : 'lazy'}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [entry.imageUrl]: true,
                              }))
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 text-center bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900">
                            <Sparkles className="w-6 h-6 text-amber-400" />
                            <span className="text-[10px] font-bold text-white line-clamp-2">
                              {entry.name}
                            </span>
                          </div>
                        )}

                        {/* Heart Remove Button (Top-Left) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveEntry(entry);
                          }}
                          title="ফেভারিট থেকে সরান"
                          aria-label="Remove from favorites"
                          className="absolute top-1.5 left-1.5 sm:top-2.5 sm:left-2.5 z-10 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/95 backdrop-blur-xs shadow-sm flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer"
                        >
                          <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-600 fill-rose-600" />
                        </button>

                        {/* Source Badge (Bottom-Left) */}
                        <span
                          className={`absolute bottom-1.5 left-1.5 sm:bottom-2 sm:left-2 z-10 px-1.5 py-0.5 rounded text-[8.5px] sm:text-[10px] font-extrabold shadow-xs ${
                            isFreelancing
                              ? 'bg-amber-500 text-white'
                              : 'bg-[#064E3B] text-white'
                          }`}
                        >
                          {sourceLabel}
                        </span>

                        {!entry.isAvailable && (
                          <span className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 z-10 rounded-md bg-rose-900/90 text-white font-semibold px-1.5 py-0.5 text-[9px] sm:text-[10px]">
                            স্টক আউট
                          </span>
                        )}
                      </div>

                      {/* Card Content */}
                      <div className="p-2 sm:p-3.5 gap-1.5 sm:gap-2 flex-1 flex flex-col justify-between min-w-0">
                        <div className="min-w-0">
                          <div className="hidden sm:flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-500 mb-0.5">
                            <span className="font-medium text-amber-700 truncate">
                              {entry.categoryName}
                            </span>
                          </div>

                          <h3 className="text-[11px] leading-[1.3] sm:text-sm sm:leading-snug font-semibold text-slate-900 line-clamp-2 min-h-[2.2rem] sm:min-h-[2.5rem] min-w-0 break-words">
                            <button
                              type="button"
                              onClick={() => handleOpenDetails(entry)}
                              className="text-left hover:text-[#EA580C] transition-colors w-full line-clamp-2 cursor-pointer"
                              title={entry.name}
                            >
                              {entry.name}
                            </button>
                          </h3>
                        </div>

                        <div className="space-y-1.5 sm:space-y-2 pt-1.5 border-t border-slate-100 min-w-0">
                          <div className="flex items-baseline justify-between gap-1 min-w-0">
                            <div>
                              <span className="hidden sm:block text-[10px] text-slate-500">
                                মূল্য
                              </span>
                              <span className="font-mono-price text-xs sm:text-base font-extrabold text-[#F59E0B]">
                                {formatBdtPrice(entry.priceBdt)}
                              </span>
                            </div>
                            {entry.retailPriceBdt && entry.retailPriceBdt > entry.priceBdt && (
                              <span className="font-mono-price text-[9.5px] sm:text-xs text-slate-400 line-through">
                                {formatBdtPrice(entry.retailPriceBdt)}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2">
                            <button
                              type="button"
                              onClick={() => handleOpenDetails(entry)}
                              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold items-center justify-center gap-1 transition-colors whitespace-nowrap min-w-0 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span className="truncate">বিস্তারিত</span>
                            </button>

                            <button
                              type="button"
                              disabled={!entry.isAvailable}
                              onClick={() => handleOrderEntry(entry)}
                              className={`min-h-[32px] sm:min-h-[36px] py-1.5 px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-xs font-bold inline-flex items-center justify-center gap-1 transition-all whitespace-nowrap min-w-0 cursor-pointer ${
                                !entry.isAvailable
                                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                  : isFreelancing
                                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#D97706] hover:to-[#EA580C] text-white shadow-2xs'
                                  : 'bg-[#064E3B] hover:bg-[#04281E] text-white shadow-2xs'
                              }`}
                            >
                              <ShoppingBag className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span className="truncate">
                                {!entry.isAvailable ? 'স্টক আউট' : 'অর্ডার করুন'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>

                    <button
                      type="button"
                      onClick={() => handleRemoveEntry(entry)}
                      className="mt-1.5 py-1 px-2 text-[10px] sm:text-[11px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg flex items-center justify-center gap-1 transition-colors self-center cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3 text-rose-500 shrink-0" />
                      <span className="truncate">মুছুন</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

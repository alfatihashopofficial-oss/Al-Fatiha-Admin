import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Edit3,
  Eye,
  FileText,
  Flag,
  Headphones,
  Headset,
  Heart,
  History,
  ImagePlus,
  Info,
  LayoutDashboard,
  Loader2,
  Lock,
  LogIn,
  MessageSquare,
  MessageSquareShare,
  PackageSearch,
  PlusCircle,
  Send,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Trash2,
  Truck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuthSessionState,
  KnownRoutePath,
  OrderLifecycleStatus,
  OrderRecord,
  ProductItem,
  ReviewRecord,
  SiteContentRecord,
  StoreSettingsConfig,
  SupportTicketCategory,
  SupportTicketMessageItem,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
  UserDeliveryProfile,
} from '../../types/commerce';
import {
  DEFAULT_DELIVERY_ESTIMATE_CONFIG,
  DEFAULT_SITE_CONTENT,
  DEFAULT_STORE_SETTINGS,
} from '../../services/demoCatalogData';
import {
  deleteOwnCustomerReview,
  fetchPaginatedProductPosts,
  PaginatedProductPostsCursor,
  reportCustomerReview,
  subscribeToApprovedReviews,
  subscribeToUserOwnReviews,
  submitCustomerReview,
  updateOwnCustomerReview,
  uploadAdminImageAsset,
} from '../../services/adminService';
import {
  createSupportTicketRecord,
  markSupportTicketReadByUser,
  replyToSupportTicketAsUser,
  subscribeToSupportTicketMessages,
  subscribeToSupportTickets,
} from '../../services/firebaseClient';

interface PageNavigationProps {
  onNavigate: (path: KnownRoutePath) => void;
  authSession?: AuthSessionState;
  userProfile?: UserDeliveryProfile | null;
  userOrders?: OrderRecord[];
  products?: ProductItem[];
  favoriteProductIds?: string[];
  onToggleFavorite?: (productId: string) => void;
  onSelectDetails?: (product: ProductItem) => void;
  onSelectOrder?: (product: ProductItem) => void;
  onRequestImageDownload?: (product: ProductItem) => void;
  siteContent?: SiteContentRecord;
  storeSettings?: StoreSettingsConfig;
}

/**
 * Shared Top Page Header Banner for Secondary Routes
 */
const PageHeaderBanner: React.FC<{
  badgeText: string;
  titleBn: string;
  subtitleEn: string;
  icon: React.ComponentType<{ className?: string }>;
  onNavigate: (path: KnownRoutePath) => void;
}> = ({ badgeText, titleBn, subtitleEn, icon: Icon, onNavigate }) => (
  <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="flex items-start sm:items-center gap-3.5">
        <div className="w-12 h-12 rounded-xl bg-orange-600 text-white border border-amber-300/60 flex items-center justify-center shrink-0 shadow-sm">
          <Icon className="w-6 h-6" />
        </div>
        <div>
          <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
            <span>{badgeText}</span>
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
            {titleBn}
          </h1>
          <p className="text-xs text-emerald-100/85 mt-0.5">{subtitleEn}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-center">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>হোম পেজ</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <PackageSearch className="w-3.5 h-3.5" />
          <span>সকল প্রোডাক্ট</span>
        </button>
      </div>
    </div>
  </div>
);

/**
 * 1. /ai-agents — AI Agent Purchase Initial Landing Page
 * Does not invent package prices or claim payment is enabled.
 */
export const AiAgentLandingPage: React.FC<PageNavigationProps> = ({ onNavigate }) => (
  <div>
    <PageHeaderBanner
      badgeText="প্রাথমিক ল্যান্ডিং পেজ · পরবর্তী ফেজে বাস্তবায়নযোগ্য"
      titleBn="AI Agent কিনুন"
      subtitleEn="AI Agent Packages & Automation (Scheduled for Future Phase)"
      icon={Bot}
      onNavigate={onNavigate}
    />

    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="bg-[#FFFBEB] border border-amber-300 rounded-xl p-4 sm:p-5 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-slate-800 space-y-1">
          <p className="font-semibold text-slate-900">
            AI Agent প্যাকেজ ও পেমেন্ট সিস্টেম এখনো চালু করা হয়নি (Preliminary Page)
          </p>
          <p className="text-slate-600 leading-relaxed">
            এই পৃষ্ঠাটি শুধুমাত্র প্রাথমিক পরিচিতির জন্য তৈরি করা হয়েছে। কোনো প্যাকেজের মূল্য এখনো নির্ধারণ করা হয়নি এবং অনলাইন পেমেন্ট বা সাবস্ক্রিপশন ক্রয় পরবর্তী নির্ধারিত ফেজে যুক্ত করা হবে।
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {[
          {
            title: 'অটোমেটেড কাস্টমার রিপ্লাই এজেন্ট',
            desc: 'রিসেলার ও অনলাইন বিক্রেতাদের পেজের সাধারণ প্রশ্নের উত্তর ও পণ্যের তথ্য প্রদানের পরিকল্পিত মডিউল।',
            status: 'পরিকল্পিত (মূল্য নির্ধারিত নয়)',
          },
          {
            title: 'অর্ডার ইনটেক ও ভেরিফিকেশন অ্যাসিস্ট্যান্ট',
            desc: 'গ্রাহকের নাম, ঠিকানা ও ফোন নম্বর সংগ্রহ করে অর্ডার ড্রাফট তৈরির ভবিষ্যৎ অটোমেশন টুল।',
            status: 'পরিকল্পিত (মূল্য নির্ধারিত নয়)',
          },
          {
            title: 'রিসেলার ক্যাটালগ সিঙ্ক এজেন্ট',
            desc: 'নতুন প্রোডাক্ট আপডেট ও স্টক নোটিফিকেশন দ্রুত রিসেলারদের কাছে পৌঁছে দেওয়ার মডিউল।',
            status: 'পরিকল্পিত (মূল্য নির্ধারিত নয়)',
          },
        ].map((item, idx) => (
          <div
            key={idx}
            className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <span className="text-xs font-semibold text-orange-700">
                মডিউল ০{idx + 1} · ডেমো প্রিভিউ
              </span>
              <h2 className="text-base font-bold text-slate-900">{item.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">প্যাকেজ মূল্য:</span>
              <span className="font-semibold text-slate-700">{item.status}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBnDigits(num: number | string): string {
  return String(num).replace(/\d/g, (d) => BN_DIGITS[Number(d)] || d);
}

/**
 * Formats a timestamp dynamically into relative time in English or Bengali
 * Examples:
 * - Just now / এইমাত্র
 * - 5 minutes ago / ৫ মিনিট আগে
 * - 2 hours ago / ২ ঘণ্টা আগে
 * - 1 day ago / ১ দিন আগে
 * - 7 days ago / ৭ দিন আগে
 */
function formatRelativePublicationTime(
  isoString: string | undefined,
  lang: 'bn' | 'en',
  nowMs: number
): string {
  if (!isoString) {
    return lang === 'en' ? 'Just now' : 'Just now';
  }
  const parsedMs = new Date(isoString).getTime();
  if (Number.isNaN(parsedMs)) {
    return lang === 'en' ? 'Just now' : 'Just now';
  }
  const diffSeconds = Math.max(0, Math.floor((nowMs - parsedMs) / 1000));
  if (diffSeconds < 60) {
    return 'Just now';
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} ${diffMinutes === 1 ? 'minute' : 'minutes'} ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
}

function getAdminRatingMeaning(rating: number): {
  bn: string;
  en: string;
  badgeTone: string;
} {
  const clamped = Math.max(1, Math.min(5, Math.round(rating || 5)));
  switch (clamped) {
    case 1:
      return {
        bn: 'সাধারণ মান / কম বিক্রয় সম্ভাবনা',
        en: 'Low quality / Low potential',
        badgeTone: 'bg-rose-50 text-rose-800 border-rose-200',
      };
    case 2:
      return {
        bn: 'গড় মানের নিচে',
        en: 'Below average',
        badgeTone: 'bg-orange-50 text-orange-800 border-orange-200',
      };
    case 3:
      return {
        bn: 'মাঝারি মান (Average)',
        en: 'Average',
        badgeTone: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 4:
      return {
        bn: 'ভালো মান ও চাহিদাসম্পন্ন (Good)',
        en: 'Good',
        badgeTone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 5:
    default:
      return {
        bn: 'অত্যন্ত ভালো / উচ্চ বিক্রয় সম্ভাবনা',
        en: 'Very good / High potential',
        badgeTone: 'bg-emerald-100 text-[#064E3B] border-emerald-300',
      };
  }
}

const POST_FEED_CATEGORY_TABS: Array<{
  id: string;
  labelBn: string;
}> = [
  { id: 'ALL', labelBn: 'সব' },
  { id: "Men's Fashion", labelBn: 'জেন্টস কালেকশন' },
  { id: "Women's Fashion", labelBn: 'লেডিস কালেকশন' },
  { id: "Kids' Products", labelBn: 'কিডস কালেকশন' },
  { id: 'Electronics', labelBn: 'ইলেকট্রনিক্স' },
  { id: 'Bags and Accessories', labelBn: 'ব্যাগ ও অ্যাক্সেসরিজ' },
  { id: 'Watches', labelBn: 'ঘড়ি কালেকশন' },
  { id: 'Beauty and Personal Care', labelBn: 'বিউটি ও কেয়ার' },
  { id: 'Home and Kitchen', labelBn: 'হোম ও কিচেন' },
];

const SUBCATEGORY_BN_LABELS: Record<string, string> = {
  'Panjabi & Kurta': 'পাঞ্জাবি ও কুর্তা',
  'Polo & T-Shirts': 'পলো ও টি-শার্ট',
  'Saree Collection': 'শাড়ি কালেকশন',
  'Modest & Abaya': 'বোরকা ও আবায়া',
  'Boys & Girls Sets': 'কিডস পোশাক',
  'Audio & Headphones': 'হেডফোন ও অডিও',
  'Smart Wearables': 'স্মার্টওয়াচ',
  'Executive Bags': 'লেদার ব্যাগ',
  'Analog Timepieces': 'ক্লাসিক ঘড়ি',
  'Skincare & Serums': 'স্কিনকেয়ার সিরাম',
  'Dining & Serveware': 'ডাইনিং সেট',
  'Lighting & Decor': 'হোম ডেকোর',
};

/**
 * 2. /posts — Facebook-Style Product Post Feed
 * Matches the reference social reseller feed design with:
 * - Top Category & Visual Subcategory filter bars
 * - Post Header ("Al Fatiha Dropshipping Platform" + green verified check + dynamic relative time)
 * - 3-Column Info Row: [প্রাইসঃ ৪৪০] | [ভেরিফাইড] | [★ ★ ★ ★ ☆ Admin Rating]
 * - Highlighted panel: "অ্যাডমিনের রিভিউ ও রিসেলারদের জন্য বিশেষ নির্দেশনা"
 * - Product Title + [READ MORE] & [IMAGE] buttons
 * - 3-Column Multi-Image Grid with blurred "+N" overlay on the 6th tile when >6 photos exist
 * - 4-Post Pagination & Infinite Scrolling (4 posts initially, +4 on scroll/click)
 */
export const PostsFeedPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  userProfile,
  products = [],
  favoriteProductIds = [],
  onToggleFavorite,
  onSelectDetails,
  onSelectOrder,
  onRequestImageDownload,
  siteContent = DEFAULT_SITE_CONTENT,
}) => {
  const BATCH_SIZE = 4;
  const [displayedPosts, setDisplayedPosts] = useState<ProductItem[]>([]);
  const [cursor, setCursor] = useState<PaginatedProductPostsCursor | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('ALL');
  const [expandedReadMoreByPostId, setExpandedReadMoreByPostId] = useState<
    Record<string, boolean>
  >({});
  const [expandedAllPhotosByPostId, setExpandedAllPhotosByPostId] = useState<
    Record<string, boolean>
  >({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isLoadingBatchRef = useRef<boolean>(false);
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const preferredLang: 'bn' | 'en' =
    userProfile?.preferredLanguage || siteContent?.defaultLanguage || 'bn';

  // Refresh relative timestamps every 30 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Build visual subcategory cards with thumbnail images (Row 2 filter strip)
  const subcategoryVisualCards = useMemo(() => {
    const sourceList = products.length > 0 ? products : displayedPosts;
    const categoryScoped =
      selectedCategory === 'ALL'
        ? sourceList
        : sourceList.filter((p) => p.category === selectedCategory);
    const seen = new Map<
      string,
      { subcategory: string; labelBn: string; image: string }
    >();
    for (const item of categoryScoped) {
      const sub = (item.subcategory || item.category || 'General').trim();
      if (!seen.has(sub)) {
        seen.set(sub, {
          subcategory: sub,
          labelBn: SUBCATEGORY_BN_LABELS[sub] || item.bengaliSubtitle?.split(' ')[0] || sub,
          image: item.mainImage,
        });
      }
    }
    return Array.from(seen.values());
  }, [products, displayedPosts, selectedCategory]);

  // Filter seed products when a category or subcategory tab is selected
  const filteredSeedProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategory !== 'ALL' && p.category !== selectedCategory) {
        return false;
      }
      if (
        selectedSubcategory !== 'ALL' &&
        (p.subcategory || '').trim() !== selectedSubcategory
      ) {
        return false;
      }
      return true;
    });
  }, [products, selectedCategory, selectedSubcategory]);

  // Load initial 4 product posts
  const loadInitialBatch = useCallback(async () => {
    if (isLoadingBatchRef.current) return;
    isLoadingBatchRef.current = true;
    setIsInitialLoading(true);
    try {
      // When category/subcategory filter is active, paginate 4 at a time from filteredSeedProducts
      if (selectedCategory !== 'ALL' || selectedSubcategory !== 'ALL') {
        const firstFour = filteredSeedProducts.slice(0, BATCH_SIZE);
        loadedIdsRef.current = new Set(firstFour.map((item) => item.id));
        setDisplayedPosts(firstFour);
        setCursor({
          offsetIndex: firstFour.length,
        });
        setHasMore(filteredSeedProducts.length > firstFour.length);
        return;
      }

      const res = await fetchPaginatedProductPosts({
        batchSize: BATCH_SIZE,
        cursor: null,
        seedProducts: products,
      });
      const uniqueBatch: ProductItem[] = [];
      const nextSet = new Set<string>();
      for (const item of res.posts) {
        if (!nextSet.has(item.id)) {
          nextSet.add(item.id);
          uniqueBatch.push(item);
        }
      }
      loadedIdsRef.current = nextSet;
      setDisplayedPosts(uniqueBatch);
      setCursor(res.nextCursor);
      setHasMore(res.hasMore);
    } finally {
      setIsInitialLoading(false);
      isLoadingBatchRef.current = false;
    }
  }, [products, selectedCategory, selectedSubcategory, filteredSeedProducts]);

  useEffect(() => {
    void loadInitialBatch();
  }, [loadInitialBatch]);

  // Load next 4 product posts on scroll or button click
  const loadNextBatch = useCallback(async () => {
    if (isLoadingBatchRef.current || !hasMore || isInitialLoading) return;
    isLoadingBatchRef.current = true;
    setIsLoadingMore(true);
    try {
      if (selectedCategory !== 'ALL' || selectedSubcategory !== 'ALL') {
        const startOffset = cursor?.offsetIndex ?? displayedPosts.length;
        const nextFour = filteredSeedProducts.slice(
          startOffset,
          startOffset + BATCH_SIZE
        );
        const deduped = nextFour.filter((item) => !loadedIdsRef.current.has(item.id));
        deduped.forEach((item) => loadedIdsRef.current.add(item.id));
        if (deduped.length > 0) {
          setDisplayedPosts((prev) => [...prev, ...deduped]);
        }
        const nextOffset = startOffset + BATCH_SIZE;
        setCursor({ offsetIndex: nextOffset });
        setHasMore(nextOffset < filteredSeedProducts.length);
        return;
      }

      const res = await fetchPaginatedProductPosts({
        batchSize: BATCH_SIZE,
        cursor,
        seedProducts: products,
      });

      const newItems: ProductItem[] = [];
      for (const item of res.posts) {
        if (!loadedIdsRef.current.has(item.id)) {
          loadedIdsRef.current.add(item.id);
          newItems.push(item);
        }
      }

      if (newItems.length > 0) {
        setDisplayedPosts((prev) => [...prev, ...newItems]);
      }
      setCursor(res.nextCursor);
      setHasMore(res.hasMore && res.posts.length > 0);
    } finally {
      setIsLoadingMore(false);
      isLoadingBatchRef.current = false;
    }
  }, [
    cursor,
    hasMore,
    isInitialLoading,
    products,
    selectedCategory,
    selectedSubcategory,
    filteredSeedProducts,
    displayedPosts.length,
  ]);

  // IntersectionObserver for automatic infinite scrolling (4 posts per batch)
  useEffect(() => {
    const sentinelEl = sentinelRef.current;
    if (!sentinelEl || !hasMore || isInitialLoading) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (first && first.isIntersecting && !isLoadingBatchRef.current) {
          void loadNextBatch();
        }
      },
      { rootMargin: '220px 0px' }
    );

    observer.observe(sentinelEl);
    return () => observer.disconnect();
  }, [hasMore, isInitialLoading, loadNextBatch]);

  return (
    <div className="bg-[#F4F6F8] min-h-screen pb-12">
      <div className="max-w-2xl mx-auto px-2.5 sm:px-4 pt-3 pb-8 space-y-3.5">
        {/* TOP FILTER BAR 1: MAIN CATEGORY PILLS (Matches Screenshot 1) */}
        <div className="bg-white rounded-xl p-2.5 sm:p-3 shadow-2xs border border-slate-100">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {POST_FEED_CATEGORY_TABS.map((cat) => {
              const isActive = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.id);
                    setSelectedSubcategory('ALL');
                  }}
                  className={`px-3.5 py-1.5 rounded-md text-xs sm:text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#F97316] text-white border border-[#F97316] font-bold shadow-2xs'
                      : 'bg-white text-[#15803D] border border-[#15803D] hover:bg-emerald-50 font-medium'
                  }`}
                >
                  {cat.labelBn}
                </button>
              );
            })}
          </div>
        </div>

        {/* TOP FILTER BAR 2: VISUAL SUBCATEGORY THUMBNAIL CARDS (Matches Screenshot 1) */}
        {subcategoryVisualCards.length > 0 && (
          <div className="bg-white rounded-xl p-2.5 sm:p-3 shadow-2xs border border-slate-100">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedSubcategory('ALL')}
                className={`px-3.5 py-2 rounded-md text-xs sm:text-sm font-bold shrink-0 transition-colors cursor-pointer ${
                  selectedSubcategory === 'ALL'
                    ? 'bg-[#F97316] text-white border border-[#F97316]'
                    : 'bg-white text-[#15803D] border border-[#15803D] hover:bg-emerald-50'
                }`}
              >
                সব
              </button>

              {subcategoryVisualCards.map((subCard) => {
                const isSubActive = selectedSubcategory === subCard.subcategory;
                return (
                  <button
                    key={subCard.subcategory}
                    type="button"
                    onClick={() =>
                      setSelectedSubcategory(
                        isSubActive ? 'ALL' : subCard.subcategory
                      )
                    }
                    className={`border rounded-md px-2.5 py-2 flex flex-col items-center justify-center min-w-[86px] sm:min-w-[98px] shrink-0 transition-all cursor-pointer ${
                      isSubActive
                        ? 'border-[#F97316] bg-orange-50/40 ring-1 ring-[#F97316]/30'
                        : 'border-slate-200 bg-white hover:border-emerald-600/60'
                    }`}
                  >
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded overflow-hidden bg-slate-50 flex items-center justify-center">
                      <img
                        src={subCard.image}
                        alt={subCard.labelBn}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <span className="text-[11px] sm:text-xs font-medium text-slate-800 mt-1.5 whitespace-nowrap">
                      {subCard.labelBn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Loading State for Initial 4 Posts */}
        {isInitialLoading && displayedPosts.length === 0 ? (
          <div className="space-y-4">
            {[1, 2, 3, 4].map((skeletonIdx) => (
              <div
                key={skeletonIdx}
                className="bg-white rounded-2xl border border-slate-100 p-4 sm:p-5 space-y-4 animate-pulse shadow-2xs"
              >
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-slate-200" />
                  <div className="space-y-2">
                    <div className="w-48 h-4 bg-slate-200 rounded" />
                    <div className="w-28 h-3 bg-slate-100 rounded" />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="h-10 bg-slate-100 rounded-lg" />
                  <div className="h-10 bg-slate-100 rounded-lg" />
                  <div className="h-10 bg-slate-100 rounded-lg" />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="aspect-3/4 bg-slate-100 rounded-md" />
                  <div className="aspect-3/4 bg-slate-100 rounded-md" />
                  <div className="aspect-3/4 bg-slate-100 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : displayedPosts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
            <MessageSquareShare className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">
              বর্তমানে কোনো প্রকাশিত প্রোডাক্ট পোস্ট নেই
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              অ্যাডমিন প্যানেল থেকে নতুন প্রোডাক্ট প্রকাশ করা হলে তা স্বয়ংক্রিয়ভাবে এই পোস্ট ফিডে প্রদর্শিত হবে।
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {displayedPosts.map((product) => {
              const allImages = [
                product.mainImage,
                ...(product.additionalImages || []),
              ].filter((img, idx, arr) => Boolean(img) && arr.indexOf(img) === idx);
              const rating = Math.max(
                1,
                Math.min(5, Math.round(product.adminRating ?? 4))
              );
              const ratingInfo = getAdminRatingMeaning(rating);
              const pubTimestamp =
                product.publishedAt || product.createdAt || product.updatedAt;
              const relativeTimeText = formatRelativePublicationTime(
                pubTimestamp,
                preferredLang,
                nowMs
              );
              const fullDesc =
                product.description ||
                product.bengaliDescription ||
                product.englishDescription ||
                product.shortDescription ||
                '';
              const isReadMoreOpen = Boolean(expandedReadMoreByPostId[product.id]);
              const isAllPhotosExpanded = Boolean(
                expandedAllPhotosByPostId[product.id]
              );
              const visibleGridImages = isAllPhotosExpanded
                ? allImages
                : allImages.slice(0, 6);
              const hiddenImageCount = Math.max(0, allImages.length - 5);
              const instructionsText =
                product.resellerInstructions && product.resellerInstructions.trim()
                  ? product.resellerInstructions
                  : `✅ মানসম্মত ও যাচাইকৃত পণ্য — রিসেলারদের জন্য বিশেষ নির্দেশনা:\n১. অর্ডার কনফার্ম করার আগে গ্রাহকের সঠিক ডেলিভারি ঠিকানা ও সচল মোবাইল নম্বর যাচাই করুন।\n২. পণ্যের রিসেলার বেস প্রাইস ৳${product.resellerBasePriceBdt}; প্রস্তাবিত খুচরা বিক্রয়মূল্য ৳${product.suggestedCustomerPriceBdt}।\n৩. ফেসবুক পেজ, গ্রুপ ও মার্কেটপ্লেসে পোস্ট করার জন্য এইচডি ছবি ডাউনলোড করে ব্যবহার করুন।`;

              return (
                <article
                  key={product.id}
                  className="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-100 space-y-3.5"
                >
                  {/* A. POST HEADER (Shop Logo, Shop Name + Green Verified Check, Relative Time + People Icon) */}
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full overflow-hidden shrink-0 shadow-xs border-2 border-emerald-700/30">
                      <img
                        src={siteContent?.siteLogoUrl || '/assets/brand-logo.jpg'}
                        alt={siteContent?.siteName || 'Al Fatiha Dropshipping Platform'}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="font-display text-base sm:text-lg font-bold text-slate-900 truncate">
                          {siteContent?.siteName || 'Al Fatiha Dropshipping Platform'}
                        </h2>
                        <span
                          className="w-5 h-5 rounded-full bg-[#16A34A] text-white inline-flex items-center justify-center shrink-0"
                          title="ভেরিফাইড শপ (Verified)"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-700 mt-0.5">
                        <Clock className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                        <time dateTime={pubTimestamp} className="font-medium">
                          {relativeTimeText}
                        </time>
                        <Users
                          className="w-4 h-4 text-slate-600 fill-slate-600 ml-1 shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </div>

                  {/* B & C. 3-COLUMN INFO ROW: [প্রাইসঃ ৪৪০] | [ভেরিফাইড] | [★ ★ ★ ★ ☆ Admin Rating] */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-0.5">
                    {/* Box 1: Admin-Configured Product Price */}
                    <div className="bg-[#F8FAFC] border border-slate-100 rounded-lg py-2.5 px-2 flex items-center justify-center text-center">
                      <span className="text-sm sm:text-base font-bold text-slate-900">
                        প্রাইসঃ {toBnDigits(product.resellerBasePriceBdt)}
                      </span>
                    </div>

                    {/* Box 2: Verified Badge */}
                    <div className="bg-[#F8FAFC] border border-slate-100 rounded-lg py-2.5 px-2 flex items-center justify-center text-center">
                      <span className="text-sm sm:text-base font-bold text-[#15803D]">
                        ভেরিফাইড
                      </span>
                    </div>

                    {/* Box 3: Right-Side Admin 1-5 Star Rating (Read-only for users/resellers) */}
                    <div
                      className="bg-[#F8FAFC] border border-slate-100 rounded-lg py-2.5 px-1.5 sm:px-2.5 flex items-center justify-center gap-0.5 sm:gap-1"
                      title={`Admin Rating: ${rating}/5 (${ratingInfo.en})`}
                      aria-label={`Admin rating ${rating} out of 5 stars`}
                    >
                      {[1, 2, 3, 4, 5].map((starNum) => {
                        const filled = starNum <= rating;
                        return (
                          <Star
                            key={starNum}
                            className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${
                              filled
                                ? 'text-[#FACC15] fill-[#FACC15]'
                                : 'text-slate-300 fill-transparent'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-slate-100" />

                  {/* PRODUCT TITLE + [READ MORE] & [IMAGE] BUTTONS */}
                  <div className="space-y-2.5">
                    <h3
                      onClick={() => onSelectDetails?.(product)}
                      className="text-base sm:text-[17px] font-normal text-slate-800 hover:text-[#064E3B] cursor-pointer tracking-wide leading-snug"
                    >
                      {product.name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* READ MORE Button (Matches Screenshot) */}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReadMoreByPostId((prev) => ({
                            ...prev,
                            [product.id]: !isReadMoreOpen,
                          }))
                        }
                        className="bg-[#F1F5F9] hover:bg-slate-200 text-[#15803D] px-2.5 py-1.5 rounded text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <span className="w-4 h-4 rounded-xs bg-[#15803D] text-white inline-flex items-center justify-center shrink-0">
                          {isReadMoreOpen ? (
                            <ChevronUp className="w-3 h-3 stroke-[3]" />
                          ) : (
                            <ChevronDown className="w-3 h-3 stroke-[3]" />
                          )}
                        </span>
                        <span>READ MORE</span>
                      </button>

                      {/* IMAGE Download Button (Matches Screenshot) */}
                      <button
                        type="button"
                        onClick={() => {
                          if (onRequestImageDownload) {
                            onRequestImageDownload(product);
                          } else if (onSelectDetails) {
                            onSelectDetails(product);
                          }
                        }}
                        className="bg-[#F1F5F9] hover:bg-slate-200 text-[#15803D] px-2.5 py-1.5 rounded text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-[#15803D] stroke-[2.4]" />
                        <span>IMAGE</span>
                      </button>

                      {/* Global Favourite Toggle Button */}
                      {onToggleFavorite && (
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(product.id)}
                          aria-label={
                            favoriteProductIds.includes(product.id)
                              ? 'ফেভারিট থেকে সরান'
                              : 'ফেভারিটে যুক্ত করুন'
                          }
                          title={
                            favoriteProductIds.includes(product.id)
                              ? 'ফেভারিট থেকে সরান'
                              : 'ফেভারিটে যুক্ত করুন'
                          }
                          className={`px-2.5 py-1.5 rounded text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                            favoriteProductIds.includes(product.id)
                              ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                              : 'bg-[#F1F5F9] border-transparent hover:bg-rose-50 text-slate-700 hover:text-rose-700'
                          }`}
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${
                              favoriteProductIds.includes(product.id)
                                ? 'text-rose-600 fill-rose-600'
                                : 'text-slate-600'
                            }`}
                          />
                          <span>
                            {favoriteProductIds.includes(product.id)
                              ? 'সেভড'
                              : 'ফেভারিট'}
                          </span>
                        </button>
                      )}

                      {/* Quick Order / Details Button */}
                      <button
                        type="button"
                        disabled={product.stockStatus === 'out_of_stock'}
                        onClick={() =>
                          onSelectOrder
                            ? onSelectOrder(product)
                            : onSelectDetails
                              ? onSelectDetails(product)
                              : onNavigate('/products')
                        }
                        className="ml-auto bg-[#064E3B] hover:bg-[#04281E] disabled:bg-slate-300 disabled:text-slate-500 text-white px-3 py-1.5 rounded text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>
                          {product.stockStatus === 'out_of_stock'
                            ? 'স্টক আউট'
                            : 'অর্ডার করুন'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* EXPANDABLE READ MORE DETAILS & ADMIN RESELLER INSTRUCTIONS */}
                  {isReadMoreOpen && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 sm:p-4 space-y-3 text-xs sm:text-sm animate-fadeIn">
                      {product.bengaliSubtitle && (
                        <p className="font-bold text-[#064E3B]">
                          {product.bengaliSubtitle}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span>ক্যাটাগরি: {product.category}</span>
                        <span>·</span>
                        <span>SKU: {product.sku}</span>
                        {product.availableSizes &&
                          product.availableSizes.length > 0 && (
                            <>
                              <span>·</span>
                              <span>সাইজ: {product.availableSizes.join(', ')}</span>
                            </>
                          )}
                        {product.availableColors &&
                          product.availableColors.length > 0 && (
                            <>
                              <span>·</span>
                              <span>কালার: {product.availableColors.join(', ')}</span>
                            </>
                          )}
                      </div>

                      <div className="text-slate-700 leading-relaxed whitespace-pre-line">
                        {fullDesc}
                      </div>

                      {/* D. Highlighted Admin Reseller Instructions Panel */}
                      <div className="rounded-xl border border-amber-300 bg-[#FFFBEB] p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-xs sm:text-sm font-bold text-[#064E3B]">
                            অ্যাডমিনের রিভিউ ও রিসেলারদের জন্য বিশেষ নির্দেশনা
                          </h4>
                          <span className="text-[11px] font-semibold text-amber-900">
                            {ratingInfo.bn} ({toBnDigits(rating)}/৫ স্টার)
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-line">
                          {instructionsText}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onSelectDetails?.(product)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                        >
                          প্রোডাক্ট ডিটেইলস দেখুন
                        </button>
                      </div>
                    </div>
                  )}

                  {/* D. COMPACT ADMIN RESELLER INSTRUCTIONS BAR (When READ MORE is collapsed) */}
                  {!isReadMoreOpen && (
                    <div
                      onClick={() =>
                        setExpandedReadMoreByPostId((prev) => ({
                          ...prev,
                          [product.id]: true,
                        }))
                      }
                      className="rounded-lg border border-amber-200/90 bg-[#FFFBEB]/80 px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-[#FFFBEB] transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="text-[11px] sm:text-xs font-bold text-[#064E3B] block">
                          অ্যাডমিনের রিভিউ ও রিসেলারদের জন্য বিশেষ নির্দেশনা
                        </span>
                        <p className="text-[11px] text-slate-700 truncate">
                          {instructionsText.replace(/\n/g, ' ')}
                        </p>
                      </div>
                      <span className="text-[11px] font-bold text-[#15803D] shrink-0">
                        বিস্তারিত ▾
                      </span>
                    </div>
                  )}

                  {/* 3-COLUMN PRODUCT IMAGES GRID WITH "+3" BLURRED OVERLAY ON 6TH TILE (Matches Screenshot 1 & 2) */}
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2 pt-0.5">
                    {visibleGridImages.map((imgUrl, idx) => {
                      const isSixthWithMore =
                        !isAllPhotosExpanded &&
                        idx === 5 &&
                        allImages.length > 6;

                      return (
                        <div
                          key={`${product.id}-grid-img-${idx}`}
                          onClick={() => {
                            if (isSixthWithMore) {
                              setExpandedAllPhotosByPostId((prev) => ({
                                ...prev,
                                [product.id]: true,
                              }));
                            } else if (onSelectDetails) {
                              onSelectDetails(product);
                            }
                          }}
                          className="relative aspect-3/4 rounded-md overflow-hidden bg-slate-100 border border-slate-200/70 cursor-pointer group"
                        >
                          <img
                            src={imgUrl}
                            alt={`${product.name} - ${idx + 1}`}
                            loading="lazy"
                            className={`w-full h-full object-cover object-center transition-transform duration-300 ${
                              isSixthWithMore
                                ? 'scale-105 blur-[3px]'
                                : 'group-hover:scale-[1.03]'
                            }`}
                          />
                          {isSixthWithMore && (
                            <div className="absolute inset-0 bg-black/35 backdrop-blur-[2px] flex items-center justify-center">
                              <span className="text-white text-2xl sm:text-3xl font-extrabold tracking-tight drop-shadow-md">
                                +{hiddenImageCount}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}

            {/* Infinite Scroll Sentinel & Load Next 4 Posts Control */}
            <div
              ref={sentinelRef}
              className="pt-2 pb-4 flex flex-col items-center justify-center"
            >
              {isLoadingMore ? (
                <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-[#064E3B] shadow-2xs">
                  <Loader2 className="w-4 h-4 animate-spin text-orange-600" />
                  <span>পরবর্তী ৪টি প্রোডাক্ট পোস্ট লোড হচ্ছে...</span>
                </div>
              ) : hasMore ? (
                <button
                  type="button"
                  onClick={() => void loadNextBatch()}
                  className="px-5 py-2.5 rounded-xl bg-white hover:bg-[#FFFBEB] text-[#064E3B] border border-slate-300 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                >
                  আরও ৪টি প্রোডাক্ট পোস্ট দেখুন (Load More)
                </button>
              ) : (
                <p className="text-xs text-slate-500 bg-white px-4 py-2 rounded-xl border border-slate-200">
                  সবগুলো প্রকাশিত প্রোডাক্ট পোস্ট প্রদর্শিত হয়েছে ({displayedPosts.length}টি পোস্ট)।
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

/**
 * 3. /active-orders — Active Orders Fallback Component (Main implementation is in OrderManagementViews.tsx)
 */
export const ActiveOrdersPage: React.FC<PageNavigationProps> = ({ onNavigate }) => {
  const [selectedActiveTab, setSelectedActiveTab] = useState<
    'all-active' | 'processing' | 'shipped' | 'delivered'
  >('all-active');

  const activeLifecycleTabs: Array<{
    id: 'all-active' | 'processing' | 'shipped' | 'delivered';
    labelBn: string;
    labelEn: string;
  }> = [
    { id: 'all-active', labelBn: 'সকল অ্যাক্টিভ অর্ডার', labelEn: 'All Active' },
    { id: 'processing', labelBn: 'প্রসেসিং', labelEn: 'Processing' },
    { id: 'shipped', labelBn: 'কুরিয়ার / শিপিং', labelEn: 'Courier / Shipping' },
    { id: 'delivered', labelBn: 'ডেলিভারি সম্পন্ন', labelEn: 'Delivered' },
  ];

  return (
    <div>
      <PageHeaderBanner
        badgeText="অ্যাক্টিভ অর্ডার ট্র্যাকিং"
        titleBn="অ্যাক্টিভ অর্ডার"
        subtitleEn="Active Orders (Processing, Courier/Shipping & Delivered — Excludes Cancelled/Returned)"
        icon={Clock}
        onNavigate={onNavigate}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center gap-1.5 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
          {activeLifecycleTabs.map((tab) => {
            const active = selectedActiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.labelBn} ({tab.labelEn})
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/**
 * 4. /order-history — Complete Order History Fallback Component
 */
export const OrderHistoryPage: React.FC<PageNavigationProps> = ({ onNavigate }) => {
  const [statusFilter, setStatusFilter] = useState<'all' | OrderLifecycleStatus>('all');

  const allStatuses: Array<{ id: 'all' | OrderLifecycleStatus; labelBn: string }> = [
    { id: 'all', labelBn: 'সকল স্ট্যাটাস (All)' },
    { id: 'pending', labelBn: 'পেন্ডিং (Pending)' },
    { id: 'processing', labelBn: 'প্রসেসিং (Processing)' },
    { id: 'shipped', labelBn: 'শিপড (Shipped)' },
    { id: 'delivered', labelBn: 'ডেলিভারড (Delivered)' },
    { id: 'cancelled', labelBn: 'বাতিল (Cancelled)' },
    { id: 'returned', labelBn: 'রিটার্নড (Returned)' },
  ];

  return (
    <div>
      <PageHeaderBanner
        badgeText="সম্পূর্ণ অর্ডার হিস্ট্রি"
        titleBn="অর্ডার লিস্ট (Order History)"
        subtitleEn="Pending, Processing, Shipped, Delivered, Cancelled & Returned Orders"
        icon={History}
        onNavigate={onNavigate}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center gap-1.5 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
          {allStatuses.map((st) => {
            const active = statusFilter === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.labelBn}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/**
 * 5. /reseller-dashboard — Reseller Dashboard Fallback
 */
export const ResellerDashboardPreliminaryPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  authSession,
  userProfile,
}) => (
  <div>
    <PageHeaderBanner
      badgeText="রিসেলার ড্যাশবোর্ড"
      titleBn="রিসেলার ড্যাশবোর্ড"
      subtitleEn="Reseller Account & Wallet Ledger"
      icon={LayoutDashboard}
      onNavigate={onNavigate}
    />
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <p className="text-xs text-slate-600">
        {userProfile?.name || authSession?.displayName || 'রিসেলার অ্যাকাউন্ট'}
      </p>
    </div>
  </div>
);

/**
 * 6. /reviews — Customer & Reseller Product Reviews Page (Phase 8 Complete Review System)
 * Shows real average ratings, product-specific reviews, Verified Purchase badges,
 * user's own review editing/deletion, and Report Review functionality.
 */
export const ReviewsPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  authSession,
  userProfile,
  userOrders = [],
  products = [],
}) => {
  const [approvedReviews, setApprovedReviews] = useState<ReviewRecord[]>([]);
  const [ownReviews, setOwnReviews] = useState<ReviewRecord[]>([]);
  const [filterProductId, setFilterProductId] = useState<string>('ALL');

  // Review form state
  const [rating, setRating] = useState<number>(5);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [comment, setComment] = useState('');
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Report review state
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<string>('');

  useEffect(() => {
    const unsub = subscribeToApprovedReviews((list) => {
      setApprovedReviews(list);
    });
    return () => unsub();
  }, []);

  const isAuthenticated =
    Boolean(authSession?.isAuthenticated) &&
    !authSession?.isTemporaryDemoState &&
    Boolean(authSession?.uid);

  useEffect(() => {
    if (!isAuthenticated || !authSession?.uid) {
      setOwnReviews([]);
      return;
    }
    const unsub = subscribeToUserOwnReviews(authSession.uid, (list) => {
      setOwnReviews(list);
    });
    return () => unsub();
  }, [isAuthenticated, authSession?.uid]);

  const deliveredOrders = useMemo(
    () => userOrders.filter((o) => o.status === 'delivered'),
    [userOrders]
  );

  const filteredReviews = useMemo(() => {
    if (filterProductId === 'ALL') return approvedReviews;
    return approvedReviews.filter((r) => r.productId === filterProductId);
  }, [approvedReviews, filterProductId]);

  const averageRating = useMemo(() => {
    if (filteredReviews.length === 0) return null;
    const sum = filteredReviews.reduce((acc, r) => acc + Number(r.rating || 0), 0);
    return (sum / filteredReviews.length).toFixed(1);
  }, [filteredReviews]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackMsg(null);
    setIsSubmitting(true);
    try {
      if (editingReviewId) {
        const targetOwn = ownReviews.find((r) => r.reviewId === editingReviewId);
        if (!targetOwn) {
          throw new Error('সম্পাদনা করার রিভিউটি পাওয়া যায়নি।');
        }
        await updateOwnCustomerReview({
          review: targetOwn,
          rating,
          comment: title.trim() ? `${title.trim()} — ${comment.trim()}` : comment.trim(),
        });
        setEditingReviewId(null);
        setComment('');
        setTitle('');
        setFeedbackMsg({
          type: 'success',
          text: 'আপনার রিভিউটি সফলভাবে আপডেট করা হয়েছে।',
        });
      } else {
        const linkedOrder =
          deliveredOrders.find((o) => o.orderId === selectedOrderId) || null;
        const selectedProd =
          products.find((p) => p.id === selectedProductId) || null;
        const effectiveProductId =
          linkedOrder?.productId || selectedProd?.id || selectedProductId || '';
        const verifiedOrderMatch =
          linkedOrder ||
          (effectiveProductId
            ? deliveredOrders.find((o) => o.productId === effectiveProductId) || null
            : null);

        await submitCustomerReview({
          authorName:
            userProfile?.name ||
            authSession?.displayName ||
            'ভেরিফাইড সদস্য',
          authorEmail: userProfile?.email || authSession?.email || '',
          product: selectedProd,
          order: verifiedOrderMatch,
          userDeliveredOrders: deliveredOrders,
          rating,
          comment: title.trim() ? `${title.trim()} — ${comment.trim()}` : comment.trim(),
        });
        setComment('');
        setTitle('');
        setSelectedOrderId('');
        setSelectedProductId('');
        setRating(5);
        setFeedbackMsg({
          type: 'success',
          text: 'আপনার রিভিউ সফলভাবে জমা হয়েছে!',
        });
      }
    } catch (err) {
      setFeedbackMsg({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'রিভিউ জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeaderBanner
        badgeText="রিভিউ ও রেটিং · ভেরিফাইড পারচেজ ও অ্যাডমিন মডারেশন"
        titleBn="গ্রাহক ও রিসেলার রিভিউ"
        subtitleEn="Verified Customer & Product Reviews (Moderated via Admin Panel)"
        icon={Star}
        onNavigate={onNavigate}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Rating Summary & Product Filter Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#FFFBEB] border border-amber-300 flex flex-col items-center justify-center shrink-0">
              <span className="font-mono-price text-lg font-bold text-slate-900 leading-none">
                {averageRating || '—'}
              </span>
              <span className="text-[10px] text-amber-800 font-semibold mt-0.5">
                / 5.0 ★
              </span>
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                প্রকৃত গ্রাহক রেটিং সারসংক্ষেপ
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                মোট অনুমোদিত রিভিউ: <strong className="text-slate-800">{filteredReviews.length}টি</strong> · কোনো ফেক বা কাল্পনিক রিভিউ প্রদর্শিত হয় না
              </p>
            </div>
          </div>

          <div className="w-full sm:w-64">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              পণ্য অনুযায়ী রিভিউ ফিল্টার করুন
            </label>
            <select
              value={filterProductId}
              onChange={(e) => setFilterProductId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white text-slate-800"
            >
              <option value="ALL">সকল পণ্য ({approvedReviews.length})</option>
              {products.map((prod) => (
                <option key={prod.id} value={prod.id}>
                  {prod.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Review Submission / Edit Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {editingReviewId
                  ? 'আপনার রিভিউ সম্পাদনা করুন (Edit Review)'
                  : 'পণ্য ও অর্ডারের অভিজ্ঞতা শেয়ার করুন'}
              </h2>
              <p className="text-xs text-slate-500">
                ডেলিভারিকৃত অর্ডারের বিপরীতে রিভিউ দিলে স্বয়ংক্রিয়ভাবে Verified Purchase ব্যাজ যুক্ত হবে
              </p>
            </div>
          </div>

          {!isAuthenticated ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-orange-600 shrink-0" />
                <span>রিভিউ জমা দেওয়ার জন্য অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/login')}
                className="px-3.5 py-2 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white font-semibold shrink-0"
              >
                লগইন করুন
              </button>
            </div>
          ) : (
            <form onSubmit={handleReviewSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    রেটিং নির্বাচন করুন (১–৫ স্টার)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1 transition-colors ${
                          rating >= star
                            ? 'bg-amber-50 border-amber-400 text-amber-800'
                            : 'bg-slate-50 border-slate-200 text-slate-400'
                        }`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            rating >= star ? 'fill-amber-400 text-amber-500' : ''
                          }`}
                        />
                        <span>{star}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {!editingReviewId && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        পণ্য নির্বাচন করুন (Product)
                      </label>
                      <select
                        value={selectedProductId}
                        onChange={(e) => setSelectedProductId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white text-slate-800"
                      >
                        <option value="">সাধারণ প্ল্যাটফর্ম রিভিউ</option>
                        {products.map((prod) => (
                          <option key={prod.id} value={prod.id}>
                            {prod.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        ডেলিভারিকৃত অর্ডার (Verified Purchase)
                      </label>
                      <select
                        value={selectedOrderId}
                        onChange={(e) => {
                          setSelectedOrderId(e.target.value);
                          const ord = deliveredOrders.find(
                            (o) => o.orderId === e.target.value
                          );
                          if (ord?.productId) {
                            setSelectedProductId(ord.productId);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white text-slate-800"
                      >
                        <option value="">অর্ডার ছাড়া / স্বয়ংক্রিয় যাচাই</option>
                        {deliveredOrders.map((ord) => (
                          <option key={ord.orderId} value={ord.orderId}>
                            {ord.orderId} — {ord.productNameSnapshot}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  রিভিউ শিরোনাম (Title)
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="যেমন: পণ্যের মান ও ডেলিভারি সার্ভিস খুবই সন্তোষজনক"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  বিস্তারিত মতামত লিখুন
                </label>
                <textarea
                  rows={3}
                  required
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="পণ্যের মান, ডেলিভারি কিংবা রিসেলার সাপোর্ট সম্পর্কে আপনার প্রকৃত অভিজ্ঞতা লিখুন..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#064E3B]"
                />
              </div>

              {feedbackMsg && (
                <div
                  className={`p-3 rounded-xl border text-xs ${
                    feedbackMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {feedbackMsg.text}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isSubmitting
                      ? 'সংরক্ষণ হচ্ছে...'
                      : editingReviewId
                        ? 'রিভিউ আপডেট করুন'
                        : 'রিভিউ সাবমিট করুন'}
                  </span>
                </button>
                {editingReviewId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingReviewId(null);
                      setTitle('');
                      setComment('');
                      setRating(5);
                    }}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100"
                  >
                    বাতিল করুন
                  </button>
                )}
              </div>
            </form>
          )}
        </div>

        {/* User's Own Submitted Reviews (Manage / Edit / Delete) */}
        {isAuthenticated && ownReviews.length > 0 && (
          <div className="bg-[#FFFBEB] rounded-2xl border border-amber-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              আপনার প্রদত্ত রিভিউসমূহ ({ownReviews.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ownReviews.map((rev) => (
                <div
                  key={rev.reviewId}
                  className="bg-white rounded-xl border border-amber-200/80 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {rev.productName || 'Al Fatiha Dropshipping Platform'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        rev.moderationStatus === 'approved'
                          ? 'bg-emerald-100 text-emerald-900'
                          : rev.moderationStatus === 'pending'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-rose-100 text-rose-900'
                      }`}
                    >
                      {rev.moderationStatus === 'approved'
                        ? 'অনুমোদিত'
                        : rev.moderationStatus === 'pending'
                          ? 'অপেক্ষমাণ (Pending)'
                          : rev.moderationStatus}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    পণ্য: {rev.productName} · রেটিং: {rev.rating} ★
                  </p>
                  <p className="text-xs text-slate-700">{rev.comment}</p>
                  <div className="flex items-center justify-end gap-3 pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingReviewId(rev.reviewId);
                        setRating(rev.rating);
                        setTitle(rev.productName);
                        setComment(rev.comment);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1 text-[#064E3B] font-semibold hover:underline"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>সম্পাদনা</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteOwnCustomerReview(rev.reviewId);
                          setFeedbackMsg({
                            type: 'success',
                            text: 'আপনার রিভিউটি মুছে ফেলা হয়েছে।',
                          });
                        } catch (err) {
                          setFeedbackMsg({
                            type: 'error',
                            text:
                              err instanceof Error
                                ? err.message
                                : 'রিভিউ মুছে ফেলতে সমস্যা হয়েছে।',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 text-rose-700 font-semibold hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>মুছুন</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Approved Public Reviews List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              প্রকাশিত ও যাচাইকৃত রিভিউসমূহ ({filteredReviews.length})
            </h3>
            <span className="text-xs text-slate-500">
              শুধুমাত্র অনুমোদিত রিভিউ প্রদর্শিত
            </span>
          </div>

          {filteredReviews.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
              <Star className="w-7 h-7 text-amber-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900">
                এখনো কোনো অনুমোদিত রিভিউ প্রকাশিত হয়নি
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                কোনো কাল্পনিক বা ফেক রিভিউ এখানে দেখানো হয় না। গ্রাহক ও রিসেলারদের প্রদত্ত রিভিউ অ্যাডমিন প্যানেল থেকে অনুমোদিত হলে এখানে প্রদর্শিত হবে।
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredReviews.map((rev) => {
                const isOwn =
                  Boolean(authSession?.uid) && rev.authorUid === authSession?.uid;
                return (
                  <article
                    key={rev.reviewId}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-2xs flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">
                              {rev.authorName}
                            </span>
                            {rev.isVerifiedPurchase && (
                              <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-semibold inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                Verified Purchase
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-medium text-[#064E3B] mt-0.5">
                            {rev.productName || 'Al Fatiha Dropshipping Platform'}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 text-amber-500 shrink-0">
                          {Array.from({ length: 5 }).map((_, idx) => (
                            <Star
                              key={idx}
                              className={`w-3.5 h-3.5 ${
                                idx < rev.rating
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-slate-200'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                        {rev.comment}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {new Date(rev.createdAt).toLocaleDateString('bn-BD')}
                        </span>
                        {!isOwn && isAuthenticated && (
                          <button
                            type="button"
                            onClick={() => {
                              setReportingReviewId(rev.reviewId);
                              setReportReason('');
                            }}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-700 font-medium"
                          >
                            <Flag className="w-3 h-3" />
                            <span>রিপোর্ট করুন</span>
                          </button>
                        )}
                      </div>

                      {reportingReviewId === rev.reviewId && (
                        <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-2">
                          <input
                            type="text"
                            value={reportReason}
                            onChange={(e) => setReportReason(e.target.value)}
                            placeholder="রিপোর্টের কারণ লিখুন (যেমন: স্প্যাম বা ভুল তথ্য)"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 bg-white text-xs"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReportingReviewId(null)}
                              className="px-2.5 py-1 rounded text-xs text-slate-600 hover:bg-white"
                            >
                              বাতিল
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await reportCustomerReview({
                                    review: rev,
                                    reason: reportReason,
                                  });
                                  setReportingReviewId(null);
                                  setFeedbackMsg({
                                    type: 'success',
                                    text: 'রিভিউ রিপোর্ট সফলভাবে জমা হয়েছে। অ্যাডমিন টিম এটি পর্যালোচনা করবে।',
                                  });
                                } catch (err) {
                                  setFeedbackMsg({
                                    type: 'error',
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : 'রিপোর্ট জমা দিতে সমস্যা হয়েছে।',
                                  });
                                }
                              }}
                              className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                            >
                              রিপোর্ট পাঠান
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * 7. /policies — Delivery, Cancellation, Returns, Privacy, Review Policy, and Terms Page
 * Dynamically connected to Firestore `/siteContent/policies_and_about` and `/settings/store_config`.
 */
export const PoliciesPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  siteContent = DEFAULT_SITE_CONTENT,
  storeSettings = DEFAULT_STORE_SETTINGS,
}) => {
  const [activeTab, setActiveTab] = useState<
    'delivery' | 'cancellation' | 'returns' | 'privacy' | 'terms' | 'review'
  >('delivery');

  const splitLines = (text: string) =>
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

  const sections = {
    delivery: {
      titleBn: 'ডেলিভারি নীতিমালা (Delivery Policy)',
      points: [
        `ঢাকার ভেতরে ডেলিভারি চার্জ: ৳${storeSettings.insideDhakaDeliveryFeeBdt} (${storeSettings.insideDhakaDaysBn || DEFAULT_DELIVERY_ESTIMATE_CONFIG.insideDhakaDaysBn})।`,
        `ঢাকার বাইরে ডেলিভারি চার্জ: ৳${storeSettings.outsideDhakaDeliveryFeeBdt} (${storeSettings.outsideDhakaDaysBn || DEFAULT_DELIVERY_ESTIMATE_CONFIG.outsideDhakaDaysBn})।`,
        ...splitLines(siteContent.deliveryPolicyBn),
      ],
    },
    cancellation: {
      titleBn: 'অর্ডার বাতিলকরণ নীতিমালা (Cancellation Policy)',
      points: splitLines(siteContent.cancellationPolicyBn),
    },
    returns: {
      titleBn: 'রিটার্ন ও রিফান্ড নীতিমালা (Return & Refund Policy)',
      points: splitLines(siteContent.returnPolicyBn),
    },
    privacy: {
      titleBn: 'গোপনীয়তা নীতি (Privacy Policy)',
      points: splitLines(siteContent.privacyPolicyBn),
    },
    terms: {
      titleBn: 'ব্যবহারের শর্তাবলী (Terms of Service)',
      points: splitLines(siteContent.termsAndConditionsBn),
    },
    review: {
      titleBn: 'রিভিউ ও রেটিং নীতিমালা (Review Policy)',
      points: splitLines(
        siteContent.reviewPolicyBn || DEFAULT_SITE_CONTENT.reviewPolicyBn || ''
      ),
    },
  };

  const currentSection = sections[activeTab];

  return (
    <div>
      <PageHeaderBanner
        badgeText={
          siteContent.isPublished
            ? `প্রকাশিত নীতিমালা · সংস্করণ #${siteContent.revisionCount || 1}`
            : 'খসড়া নীতিমালা (Draft Mode)'
        }
        titleBn="নীতিমালা ও শর্তাবলী (Policies)"
        subtitleEn="Delivery, Cancellation, Returns, Privacy, Review Policy & Terms"
        icon={FileText}
        onNavigate={onNavigate}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="bg-[#FFFBEB] border border-amber-300 rounded-xl p-4 flex items-start gap-3">
          <Truck className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
          <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
            <strong className="text-slate-900">ডেলিভারি ও নীতিমালা বিজ্ঞপ্তি:</strong>{' '}
            {storeSettings.deliveryDisclaimerBn ||
              'ডেলিভারি সময়সীমা সম্পূর্ণ আনুমানিক এবং অ্যাডমিন প্যানেল থেকে পরিচালিত।'}
          </p>
        </div>

        <div className="flex items-center gap-1.5 p-1 bg-slate-200/75 rounded-lg overflow-x-auto">
          {(
            [
              ['delivery', 'ডেলিভারি'],
              ['cancellation', 'অর্ডার বাতিল'],
              ['returns', 'রিটার্ন ও রিফান্ড'],
              ['privacy', 'গোপনীয়তা নীতি'],
              ['terms', 'শর্তাবলী'],
              ['review', 'রিভিউ নীতিমালা'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                activeTab === key
                  ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {currentSection.titleBn}
            </h2>
            <span className="text-xs font-medium text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded">
              {siteContent.isPublished ? 'প্রকাশিত (Published)' : 'খসড়া (Draft)'} · রিভিশন #
              {siteContent.revisionCount || 1}
            </span>
          </div>

          <ul className="space-y-3">
            {currentSection.points.map((pt, idx) => (
              <li
                key={idx}
                className="text-xs sm:text-sm text-slate-700 flex items-start gap-2.5 leading-relaxed"
              >
                <span className="font-mono-price text-xs font-bold text-orange-600 mt-0.5">
                  0{idx + 1}.
                </span>
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
};

/**
 * 8. /about — Professional Company Information Page
 * Dynamically connected to Firestore `/siteContent/policies_and_about`.
 * Never invents registration certificates, physical showrooms, or unsupported claims.
 */
export const AboutUsPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  siteContent = DEFAULT_SITE_CONTENT,
}) => (
  <div>
    <PageHeaderBanner
      badgeText={`প্রতিষ্ঠানের পরিচিতি · ${siteContent.siteName || 'Al Fatiha Dropshipping Platform'}`}
      titleBn="আমাদের সম্পর্কে (About Us)"
      subtitleEn="Bangladeshi E-Commerce, Dropshipping & Reseller Platform"
      icon={Info}
      onNavigate={onNavigate}
    />

    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-4">
        <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
          {siteContent.aboutUsTitleBn ||
            'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম — আপনার আস্থার প্রথম ধাপ'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
          {siteContent.aboutUsBodyBn}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3">
          <div className="p-4 rounded-xl bg-[#FFFBEB] border border-amber-200/80 space-y-1.5">
            <h3 className="text-sm font-bold text-[#064E3B]">ক্রেতাদের জন্য সুবিধা</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              সহজ ক্যাটাগরি ব্রাউজিং, স্পষ্ট বাংলাদেশি টাকা (৳) মূল্য তালিকা এবং কুরিয়ারের মাধ্যমে হোম ডেলিভারি সুবিধা।
            </p>
          </div>
          <div className="p-4 rounded-xl bg-[#FFFBEB] border border-amber-200/80 space-y-1.5">
            <h3 className="text-sm font-bold text-[#064E3B]">রিসেলারদের জন্য সুযোগ</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              পণ্য মজুদ না রেখেই ক্যাটালগ শেয়ার করে অর্ডার সংগ্রহ এবং অর্ডার প্রসেসিং ও ডেলিভারি ব্যবস্থাপনার সমন্বিত প্ল্যাটফর্ম।
            </p>
          </div>
        </div>

        {(siteContent.contactPhone ||
          siteContent.contactEmail ||
          siteContent.businessHoursBn) && (
          <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {siteContent.contactPhone && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">অফিসিয়াল যোগাযোগ নম্বর:</span>
                <span className="font-mono-price font-bold text-slate-900">
                  {siteContent.contactPhone}
                </span>
              </div>
            )}
            {siteContent.contactEmail && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">অফিসিয়াল ইমেইল:</span>
                <span className="font-semibold text-slate-900">
                  {siteContent.contactEmail}
                </span>
              </div>
            )}
            {siteContent.businessHoursBn && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">সেবা সময়সূচি:</span>
                <span className="font-semibold text-slate-900">
                  {siteContent.businessHoursBn}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  </div>
);

const SUPPORT_CATEGORY_LABELS_BN: Record<SupportTicketCategory, string> = {
  account_problem: 'Account Problem (অ্যাকাউন্ট সমস্যা)',
  payment_problem: 'Payment Problem (পেমেন্ট সমস্যা)',
  subscription_problem: 'Subscription Problem (সাবস্ক্রিপশন সমস্যা)',
  product_problem: 'Product Problem (প্রোডাক্ট সমস্যা)',
  order_problem: 'Order Problem (অর্ডার সমস্যা)',
  wallet_withdrawal_problem: 'Wallet / Withdrawal Problem (ওয়ালেট / উত্তোলন সমস্যা)',
  technical_problem: 'Technical Problem (টেকনিক্যাল সমস্যা)',
  order_issue: 'Order Problem (অর্ডার সংক্রান্ত সমস্যা)',
  payment_issue: 'Payment Problem (পেমেন্ট যাচাইকরণ)',
  subscription_issue: 'Subscription Problem (AI Agent সাবস্ক্রিপশন)',
  withdrawal_issue: 'Wallet / Withdrawal Problem (উত্তোলন সমস্যা)',
  product_issue: 'Product Problem (পণ্য সংক্রান্ত)',
  account_verification: 'Account Problem (অ্যাকাউন্ট ভেরিফিকেশন)',
  delivery_delay: 'Order Problem (ডেলিভারি বিলম্ব)',
  wallet_settlement: 'Wallet / Withdrawal Problem (ওয়ালেট হিসাব)',
  return_dispute: 'Order Problem (রিটার্ন ও ডিসপিউট)',
  other: 'Other (অন্যান্য)',
};

const SUPPORT_STATUS_LABELS_BN: Record<SupportTicketStatus, string> = {
  open: 'OPEN (ওপেন)',
  in_progress: 'IN_PROGRESS (প্রক্রিয়াধীন)',
  waiting_for_user: 'WAITING_FOR_USER (আপনার উত্তরের অপেক্ষায়)',
  resolved: 'RESOLVED (সমাধানকৃত)',
  closed: 'CLOSED (বন্ধ)',
};

const SUPPORT_PRIORITY_LABELS_BN: Record<SupportTicketPriority, string> = {
  low: 'Low (সাধারণ)',
  normal: 'Normal (স্বাভাবিক)',
  high: 'High (জরুরি)',
  urgent: 'Urgent (অতি জরুরি)',
};

/**
 * 9. /support — Dedicated Support Center with Support Tickets & Real-Time Chat
 * - Section A: Create New Support Ticket ("টিকিট তৈরি করুন")
 * - Section B: My Support Tickets (Ticket ID, Subject, Category, Creation date, Last updated, Status badge)
 * - Real-time two-way Ticket Chat / Conversation System (supportTickets/{ticketId}/messages)
 */
export const SupportPreliminaryPage: React.FC<PageNavigationProps> = ({
  onNavigate,
  authSession,
  userProfile,
  userOrders = [],
}) => {
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportTicketCategory>('account_problem');
  const [orderId, setOrderId] = useState('');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Ticket history filter & active conversation thread
  const [statusFilter, setStatusFilter] = useState<'ALL' | SupportTicketStatus>('ALL');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [liveMessages, setLiveMessages] = useState<SupportTicketMessageItem[]>([]);
  const [userReplyText, setUserReplyText] = useState('');
  const [replyAttachmentUrl, setReplyAttachmentUrl] = useState('');
  const [isUploadingReplyAttachment, setIsUploadingReplyAttachment] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const isRealAuthenticated =
    Boolean(authSession?.isAuthenticated) &&
    !authSession?.isTemporaryDemoState &&
    Boolean(authSession?.uid);

  useEffect(() => {
    if (!isRealAuthenticated || !authSession?.uid) {
      setTickets([]);
      return;
    }
    const unsub = subscribeToSupportTickets(
      authSession.uid,
      (list) => setTickets(list),
      () => setTickets([])
    );
    return () => unsub();
  }, [isRealAuthenticated, authSession?.uid]);

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'ALL') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.ticketId === selectedTicketId) || null,
    [tickets, selectedTicketId]
  );

  // Subscribe to real-time subcollection messages when a ticket is selected
  useEffect(() => {
    if (!activeTicket) {
      setLiveMessages([]);
      return;
    }
    if (activeTicket.userUnread) {
      void markSupportTicketReadByUser(activeTicket);
    }
    const unsubMessages = subscribeToSupportTicketMessages(
      activeTicket,
      (msgs) => {
        setLiveMessages(msgs);
        setTimeout(() => {
          chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 80);
      }
    );
    return () => unsubMessages();
  }, [activeTicket]);

  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'new_ticket' | 'reply'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (target === 'new_ticket') {
      setIsUploadingAttachment(true);
    } else {
      setIsUploadingReplyAttachment(true);
    }
    setFeedback(null);
    try {
      const uploadedUrl = await uploadAdminImageAsset({
        file,
        folder: 'support_attachments',
        targetId: authSession?.uid || 'support',
      });
      if (target === 'new_ticket') {
        setAttachmentUrl(uploadedUrl);
      } else {
        setReplyAttachmentUrl(uploadedUrl);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'সংযুক্ত ছবি আপলোড করতে সমস্যা হয়েছে।',
      });
    } finally {
      if (target === 'new_ticket') {
        setIsUploadingAttachment(false);
      } else {
        setIsUploadingReplyAttachment(false);
      }
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsSubmitting(true);
    try {
      const created = await createSupportTicketRecord({
        subject,
        category,
        description,
        orderId,
        attachmentUrl,
        resellerName:
          userProfile?.name ||
          authSession?.displayName ||
          'রিসেলার সদস্য',
        resellerEmail: userProfile?.email || authSession?.email || '',
      });
      setSubject('');
      setDescription('');
      setOrderId('');
      setAttachmentUrl('');
      setSelectedTicketId(created.ticketId);
      setFeedback({
        type: 'success',
        text: `আপনার সাপোর্ট টিকিট (${created.ticketId}) সফলভাবে তৈরি হয়েছে। নিচে রিয়েল-টাইম চ্যাট বক্সে অ্যাডমিনের উত্তর দেখতে পারবেন।`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'সাপোর্ট টিকিট তৈরি করতে সমস্যা হয়েছে।',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendUserReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || (!userReplyText.trim() && !replyAttachmentUrl)) return;
    setIsSendingReply(true);
    setFeedback(null);
    try {
      await replyToSupportTicketAsUser({
        ticket: activeTicket,
        replyText: userReplyText,
        attachmentUrl: replyAttachmentUrl,
      });
      setUserReplyText('');
      setReplyAttachmentUrl('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'উত্তর পাঠাতে সমস্যা হয়েছে।',
      });
    } finally {
      setIsSendingReply(false);
    }
  };

  return (
    <div className="bg-slate-50 min-h-screen pb-10">
      {/* Main Support Center Header */}
      <div className="bg-gradient-to-r from-[#04281E] via-[#064E3B] to-[#04281E] text-[#FFFBEB] border-b border-amber-400/40">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-orange-600 text-white border border-amber-300/60 flex items-center justify-center shrink-0 shadow-sm">
              <Headset className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-amber-300 font-semibold">
                <span>Support Center · সাপোর্ট সেন্টার</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight mt-0.5">
                Support Center (সাপোর্ট সেন্টার)
              </h1>
              <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
                আপনার যেকোনো সমস্যা বা সহযোগিতার জন্য আমাদের সাপোর্ট টিমের সঙ্গে যোগাযোগ করুন।
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-[#FFFBEB] border border-amber-300/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>হোম পেজ</span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!isRealAuthenticated ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                সাপোর্ট টিকিট ও রিয়েল-টাইম চ্যাট ব্যবহার করতে লগইন করুন
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                আপনার অ্যাকাউন্টে লগইন করে নতুন সাপোর্ট টিকিট তৈরি করুন এবং সরাসরি অ্যাডমিন সাপোর্ট টিমের সাথে চ্যাট করুন।
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="px-5 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-bold shrink-0 cursor-pointer"
            >
              লগইন করুন (Login)
            </button>
          </div>
        ) : (
          <>
            {/* SECTION A: CREATE NEW SUPPORT TICKET */}
            <div
              ref={formCardRef}
              className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    নতুন সাপোর্ট টিকিট তৈরি করুন (Create New Support Ticket)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    আপনার সমস্যার ধরন ও বিস্তারিত বিবরণ লিখে টিকিট তৈরি করুন।
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#064E3B] bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-lg">
                  {userProfile?.name || authSession?.displayName || 'রিসেলার'}
                </span>
              </div>

              <form onSubmit={handleCreateTicket} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ১. সমস্যার শিরোনাম (Subject) *
                    </label>
                    <input
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="সমস্যার সংক্ষিপ্ত শিরোনাম লিখুন"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ২. সমস্যার ধরন (Category) *
                    </label>
                    <select
                      value={category}
                      onChange={(e) =>
                        setCategory(e.target.value as SupportTicketCategory)
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:border-[#064E3B]"
                    >
                      <option value="account_problem">
                        Account Problem (অ্যাকাউন্ট সমস্যা)
                      </option>
                      <option value="payment_problem">
                        Payment Problem (পেমেন্ট সমস্যা)
                      </option>
                      <option value="subscription_problem">
                        Subscription Problem (সাবস্ক্রিপশন সমস্যা)
                      </option>
                      <option value="product_problem">
                        Product Problem (প্রোডাক্ট সমস্যা)
                      </option>
                      <option value="order_problem">
                        Order Problem (অর্ডার সমস্যা)
                      </option>
                      <option value="wallet_withdrawal_problem">
                        Wallet / Withdrawal Problem (ওয়ালেট / উত্তোলন সমস্যা)
                      </option>
                      <option value="technical_problem">
                        Technical Problem (টেকনিক্যাল সমস্যা)
                      </option>
                      <option value="other">Other (অন্যান্য)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      সংশ্লিষ্ট অর্ডার আইডি (ঐচ্ছিক)
                    </label>
                    <select
                      value={orderId}
                      onChange={(e) => setOrderId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:border-[#064E3B]"
                    >
                      <option value="">প্রযোজ্য নয় (সাধারণ সহায়তা)</option>
                      {userOrders.map((o) => (
                        <option key={o.orderId} value={o.orderId}>
                          {o.orderId} — {o.productNameSnapshot}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ৩. সমস্যার বিস্তারিত বিবরণ (Detailed Description) *
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="আপনার সমস্যার বিস্তারিত বিবরণ এখানে লিখুন..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                  />
                </div>

                {/* Optional Attachment Upload */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-slate-800 block">
                      স্ক্রিনশট বা সংযুক্ত ছবি (Optional Attachment)
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      পেমেন্ট প্রুফ, স্ক্রিনশট বা পণ্যের ছবি সংযুক্ত করতে পারেন
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer inline-flex items-center gap-1.5">
                      <ImagePlus className="w-4 h-4 text-[#064E3B]" />
                      <span>
                        {isUploadingAttachment
                          ? 'আপলোড হচ্ছে...'
                          : attachmentUrl
                            ? 'ছবি পরিবর্তন করুন'
                            : 'ছবি নির্বাচন করুন'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleAttachmentUpload(e, 'new_ticket')}
                        className="hidden"
                      />
                    </label>
                    {attachmentUrl && (
                      <button
                        type="button"
                        onClick={() => setAttachmentUrl('')}
                        className="text-xs text-rose-700 hover:underline font-medium cursor-pointer"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>

                {feedback && (
                  <div
                    className={`p-3.5 rounded-xl border text-xs font-medium ${
                      feedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                        : 'bg-rose-50 border-rose-200 text-rose-950'
                    }`}
                  >
                    {feedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || isUploadingAttachment}
                  className="px-5 py-3 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSubmitting ? 'তৈরি হচ্ছে...' : 'টিকিট তৈরি করুন'}</span>
                </button>
              </form>
            </div>

            {/* SECTION B: MY SUPPORT TICKETS & REAL-TIME CONVERSATION SYSTEM */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: My Support Tickets List */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap bg-white p-4 rounded-2xl border border-slate-200">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      আমার সাপোর্ট টিকিটসমূহ ({filteredTickets.length})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      চ্যাট ওপেন করতে যেকোনো টিকিটে ক্লিক করুন
                    </p>
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as 'ALL' | SupportTicketStatus)
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-semibold"
                  >
                    <option value="ALL">সকল স্ট্যাটাস</option>
                    <option value="open">OPEN</option>
                    <option value="in_progress">IN_PROGRESS</option>
                    <option value="waiting_for_user">WAITING_FOR_USER</option>
                    <option value="resolved">RESOLVED</option>
                    <option value="closed">CLOSED</option>
                  </select>
                </div>

                {filteredTickets.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                    আপনার এখনো কোনো সাপোর্ট টিকিট নেই। উপরের ফর্ম থেকে নতুন টিকিট তৈরি করুন।
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredTickets.map((t) => {
                      const isSelected = activeTicket?.ticketId === t.ticketId;
                      return (
                        <button
                          key={t.ticketId}
                          type="button"
                          onClick={() => setSelectedTicketId(t.ticketId)}
                          className={`w-full text-left rounded-2xl border p-4 space-y-2 transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#FFFBEB] border-[#064E3B] ring-2 ring-[#064E3B]/15 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-price text-xs font-bold text-[#064E3B]">
                                {t.ticketId}
                              </span>
                              {t.userUnread && (
                                <span className="px-2 py-0.5 rounded-md bg-orange-600 text-white text-[10px] font-bold">
                                  নতুন উত্তর
                                </span>
                              )}
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                t.status === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : t.status === 'waiting_for_user'
                                    ? 'bg-orange-100 text-orange-900'
                                    : t.status === 'in_progress'
                                      ? 'bg-sky-100 text-sky-900'
                                      : t.status === 'closed'
                                        ? 'bg-slate-200 text-slate-700'
                                        : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {SUPPORT_STATUS_LABELS_BN[t.status] || t.status.toUpperCase()}
                            </span>
                          </div>

                          <h4 className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-1">
                            {t.subject}
                          </h4>

                          {t.lastMessagePreview && (
                            <p className="text-xs text-slate-600 line-clamp-1">
                              {t.lastMessagePreview}
                            </p>
                          )}

                          <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-slate-700">
                              {SUPPORT_CATEGORY_LABELS_BN[t.category] || t.category}
                            </span>
                            <span>
                              তৈরি: {new Date(t.createdAt).toLocaleDateString('bn-BD')} · আপডেট:{' '}
                              {new Date(t.lastMessageAt || t.updatedAt).toLocaleTimeString(
                                'bn-BD',
                                { hour: '2-digit', minute: '2-digit' }
                              )}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Real-Time Two-Way Ticket Chat / Conversation View */}
              <div className="lg:col-span-7">
                {!activeTicket ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2.5">
                    <MessageSquare className="w-8 h-8 text-slate-300 mx-auto" />
                    <h4 className="text-sm sm:text-base font-bold text-slate-900">
                      রিয়েল-টাইম কথোপকথন দেখতে একটি টিকিট নির্বাচন করুন
                    </h4>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      বাম পাশের তালিকা থেকে যেকোনো সাপোর্ট টিকিটে ক্লিক করলে সম্পূর্ণ বার্তা ইতিহাস এবং সরাসরি মেসেজ পাঠানোর অপশন দেখতে পাবেন।
                    </p>
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs flex flex-col">
                    {/* Conversation Header */}
                    <div className="px-5 py-4 bg-[#FFFBEB] border-b border-amber-200/80 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-price text-xs font-bold text-[#064E3B]">
                            {activeTicket.ticketId}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                            {SUPPORT_STATUS_LABELS_BN[activeTicket.status] ||
                              activeTicket.status.toUpperCase()}
                          </span>
                          {activeTicket.priority && (
                            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-semibold">
                              Priority:{' '}
                              {SUPPORT_PRIORITY_LABELS_BN[activeTicket.priority] ||
                                activeTicket.priority}
                            </span>
                          )}
                          {activeTicket.orderId && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono-price">
                              Order: {activeTicket.orderId}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {activeTicket.subject}
                        </h3>
                        <p className="text-[11px] text-slate-600">
                          সমস্যার ধরন:{' '}
                          {SUPPORT_CATEGORY_LABELS_BN[activeTicket.category] ||
                            activeTicket.category}{' '}
                          · খোলা হয়েছে:{' '}
                          {new Date(activeTicket.createdAt).toLocaleString('bn-BD')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedTicketId(null)}
                        className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-amber-100/60 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Chronological Real-Time Messages Thread */}
                    <div className="p-4 sm:p-5 space-y-3 max-h-[420px] overflow-y-auto bg-slate-50/70">
                      {(liveMessages.length > 0
                        ? liveMessages
                        : [
                            {
                              messageId: 'initial',
                              senderUid: activeTicket.resellerUid,
                              senderRole: 'reseller' as const,
                              senderName: activeTicket.resellerName,
                              message: activeTicket.description,
                              attachmentUrl: activeTicket.attachmentUrl,
                              createdAt: activeTicket.createdAt,
                            },
                          ]
                      ).map((msg) => {
                        const isAdminMsg = msg.senderRole === 'admin';
                        return (
                          <div
                            key={msg.messageId}
                            className={`p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                              isAdminMsg
                                ? 'bg-emerald-50/95 border-emerald-200 ml-4 sm:ml-8'
                                : 'bg-white border-slate-200 mr-4 sm:mr-8'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span
                                className={`font-bold ${
                                  isAdminMsg ? 'text-[#064E3B]' : 'text-slate-900'
                                }`}
                              >
                                {isAdminMsg
                                  ? `${msg.senderName} · Admin`
                                  : `${msg.senderName} · Reseller`}
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {new Date(msg.createdAt).toLocaleString('bn-BD')}
                              </span>
                            </div>
                            <p className="text-slate-800 leading-relaxed whitespace-pre-line break-words">
                              {msg.message}
                            </p>
                            {msg.attachmentUrl && (
                              <div className="pt-1.5">
                                <img
                                  src={msg.attachmentUrl}
                                  alt="Ticket attachment"
                                  className="max-h-48 rounded-xl border border-slate-200 object-contain bg-white"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <div ref={chatBottomRef} />
                    </div>

                    {/* Message Input Area or Closed Ticket Notice */}
                    {activeTicket.status !== 'closed' ? (
                      <form
                        onSubmit={handleSendUserReply}
                        className="p-4 bg-white border-t border-slate-200 space-y-2.5"
                      >
                        {activeTicket.status === 'resolved' && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                            এই টিকিটটি বর্তমানে <strong>RESOLVED</strong> হিসেবে চিহ্নিত। আপনি নতুন বার্তা পাঠালে এটি স্বয়ংক্রিয়ভাবে পুনরায় <strong>OPEN</strong> হবে।
                          </div>
                        )}
                        {replyAttachmentUrl && (
                          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg text-xs">
                            <span className="text-emerald-800 font-medium">
                              সংযুক্ত ছবি যুক্ত হয়েছে
                            </span>
                            <button
                              type="button"
                              onClick={() => setReplyAttachmentUrl('')}
                              className="text-rose-600 hover:underline font-semibold cursor-pointer"
                            >
                              বাতিল করুন
                            </button>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <label
                            title="ছবি সংযুক্ত করুন"
                            className="p-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 cursor-pointer shrink-0"
                          >
                            <ImagePlus className="w-4 h-4 text-[#064E3B]" />
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => void handleAttachmentUpload(e, 'reply')}
                              className="hidden"
                            />
                          </label>
                          <input
                            type="text"
                            value={userReplyText}
                            onChange={(e) => setUserReplyText(e.target.value)}
                            placeholder="সাপোর্ট টিমের কাছে আপনার বার্তা লিখুন..."
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:border-[#064E3B]"
                          />
                          <button
                            type="submit"
                            disabled={
                              isSendingReply ||
                              isUploadingReplyAttachment ||
                              (!userReplyText.trim() && !replyAttachmentUrl)
                            }
                            className="px-4 py-2.5 rounded-xl bg-[#064E3B] hover:bg-[#04281E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {isSendingReply ? 'পাঠানো হচ্ছে...' : 'পাঠান (Send)'}
                            </span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="p-4 bg-slate-100 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
                        <span>
                          এই সাপোর্ট টিকিটটি বন্ধ (Closed) করা হয়েছে। নতুন কোনো সমস্যার জন্য অনুগ্রহ করে নতুন টিকিট তৈরি করুন।
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTicketId(null);
                            formCardRef.current?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#064E3B] text-white font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          <span>নতুন টিকিট তৈরি করুন</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/**
 * 10. /login & /register — Preliminary Authentication Pages
 */
export const PreliminaryAuthPage: React.FC<{
  mode: 'login' | 'register';
  authSession: {
    isAuthenticated: boolean;
    isTemporaryDemoState: boolean;
    uid: string | null;
    displayName: string | null;
    phoneOrEmail: string | null;
  };
  hasPendingOrder?: boolean;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNavigate: (path: KnownRoutePath) => void;
}> = ({
  mode,
  authSession,
  hasPendingOrder = false,
  onGoogleSignIn,
  onSignOut,
  onNavigate,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const isLogin = mode === 'login';
  const isAuthenticated =
    authSession.isAuthenticated && !authSession.isTemporaryDemoState && !!authSession.uid;

  const handleGoogleAuth = async () => {
    setStatusMessage(null);
    setIsSigningIn(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Google লগইন সম্পন্ন করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <div>
      <PageHeaderBanner
        badgeText="Firebase Authentication সক্রিয় · কাস্টমার ও রিসেলার অ্যাকাউন্ট"
        titleBn={isLogin ? 'লগইন করুন (Login)' : 'রেজিস্ট্রেশন করুন (Register)'}
        subtitleEn="Sign in with Google via Firebase Authentication to Place & Track Orders"
        icon={isLogin ? LogIn : UserPlus}
        onNavigate={onNavigate}
      />

      <div className="max-w-md mx-auto px-4 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-xs space-y-5">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setStatusMessage(null);
                onNavigate('/login');
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                isLogin
                  ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              লগইন (Login)
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusMessage(null);
                onNavigate('/register');
              }}
              className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                !isLogin
                  ? 'bg-[#064E3B] text-[#FFFBEB] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              রেজিস্ট্রেশন (Register)
            </button>
          </div>

          {hasPendingOrder && !isAuthenticated && (
            <div className="p-3.5 rounded-xl bg-orange-50 border border-orange-300 text-xs text-orange-950 leading-relaxed">
              <strong>অর্ডার অপেক্ষমাণ:</strong> সাইন-ইন সম্পন্ন করার সাথে সাথেই আপনার নির্বাচিত পণ্যের অর্ডার ফর্মটি স্বয়ংক্রিয়ভাবে খুলে যাবে।
            </div>
          )}

          {isAuthenticated ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs">
                <span className="inline-block px-2 py-0.5 rounded bg-[#064E3B] text-white font-semibold text-[11px]">
                  লগইনকৃত অ্যাকাউন্ট (Signed In)
                </span>
                <p className="text-sm font-bold text-slate-900 pt-1">
                  {authSession.displayName || 'Al Fatiha User'}
                </p>
                <p className="text-slate-600">{authSession.phoneOrEmail}</p>
              </div>

              <button
                type="button"
                onClick={() => onSignOut()}
                className="w-full py-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold transition-colors"
              >
                লগআউট করুন (Sign Out)
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={isSigningIn}
                onClick={handleGoogleAuth}
                className="w-full py-3 px-4 rounded-xl bg-[#064E3B] hover:bg-[#04281E] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5 shadow-sm transition-colors"
              >
                <LogIn className="w-4 h-4 text-amber-300" />
                <span>
                  {isSigningIn
                    ? 'Google সাইন-ইন পপআপ খুলছে...'
                    : isLogin
                      ? 'Google দিয়ে দ্রুত লগইন করুন'
                      : 'Google দিয়ে নতুন অ্যাকাউন্ট খুলুন'}
                </span>
              </button>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed"
            >
              {statusMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * 11. /admin — Restricted Admin Route Fallback Component
 */
export const RestrictedAdminPlaceholderPage: React.FC<PageNavigationProps> = ({
  onNavigate,
}) => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
    <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-5 shadow-xs">
      <div className="flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <span className="text-xs font-semibold text-rose-700">
            সংরক্ষিত রুট (/admin) · অ্যাক্সেস সীমাবদ্ধ
          </span>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
            Restricted Administrator Route
          </h1>
        </div>
      </div>

      <div>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
        >
          হোম পেজে ফিরে যান
        </button>
      </div>
    </div>
  </div>
);

/**
 * 12. 404 Not Found Page for Invalid Routes
 */
export const NotFoundPage: React.FC<{
  invalidPath: string;
  onNavigate: (path: KnownRoutePath) => void;
}> = ({ invalidPath, onNavigate }) => (
  <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 text-center">
    <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-4 shadow-xs">
      <span className="font-mono-price text-xs font-bold text-orange-600 bg-orange-50 px-2.5 py-1 rounded">
        404 · ROUTE NOT FOUND
      </span>
      <h1 className="font-display text-2xl font-bold text-slate-900">
        পৃষ্ঠাটি পাওয়া যায়নি (Page Not Found)
      </h1>
      <p className="text-xs sm:text-sm text-slate-600">
        আপনি যে ঠিকানাটি (<code className="font-mono text-slate-800">{invalidPath}</code>) খুঁজছেন তা আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে বিদ্যমান নেই।
      </p>
      <div className="pt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="px-4 py-2.5 rounded-lg bg-[#064E3B] hover:bg-[#04281E] text-white text-xs font-semibold transition-colors"
        >
          হোম পেজে যান
        </button>
        <button
          type="button"
          onClick={() => onNavigate('/products')}
          className="px-4 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors"
        >
          সকল প্রোডাক্ট দেখুন
        </button>
      </div>
    </div>
  </div>
);
